// オブジェクトを動かすプラグイン。編集のダイアログでの配置変更と、持ち運び（持つ・回す・置く）を扱う。
// 部屋の形状やほかの機能は、createObjectMover に渡す options から受け取る。
//   objects: 動かせる物の Map（id → { id, label, group, target, initial, radius, lift, gripHeight, gripWidth, seat? }）
//     group は動かす three.js のオブジェクト、target はプレイヤーとの距離を測る位置（x・z・wz）、
//     initial は初期の [x, z, 向き]、seat はその物に付いた座席（椅子など）
//   area: { halfW, halfD, zOffset, allow?(x, z, radius) } 置ける範囲。zOffset は部屋のローカル座標とワールド座標の Z の差
//   seats: 座席の一覧（座席に重ねて置けないようにする）
//   colliders: 壁や固定の家具の当たり判定の配列
//   player(): プレイヤーの three.js のオブジェクト
//   locks(): 共有のロック（acquire・release・renew・owner・self）。flush(key): 共有状態の送信を待つ
//   isSeated(): 座っているか。canCarry(): 持ち運びを続けられるか（伏せている・ドアを使っているなどで false）
//   ui: { isOpen(), open(), close() } ダイアログを開いている間の扱い
//   syncCarry(id, model, original): 省略可。持ち運び中の見た目を毎フレーム合わせる（回転する羽根など）
//   showToast(text) / wrapAngle(angle) / t(key)
//   keyPrefix: 共有状態とロックのキーの接頭辞（既定は object.）
//   hooks: 省略可。判定のフック object:move（物の id）で、編集と持ち運びを取りやめられる
export function createObjectMover({
  objects,
  area,
  seats = [],
  colliders,
  player,
  locks: getLocks,
  flush,
  isSeated,
  canCarry = () => true,
  ui,
  syncCarry,
  showToast,
  wrapAngle,
  t: tr,
  keyPrefix = 'object.',
  hooks
}) {
  const { halfW, halfD, zOffset: ROOM_Z_OFFSET = 0, allow = () => true } = area;
  function read(id) {
    const f = objects.get(id);
    return f ? [f.group.position.x, f.group.position.z, f.group.rotation.y] : null;
  }
  function validate(id, v) {
    const f = objects.get(id);
    if (!f || !Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite) || Math.abs(v[2]) > Math.PI * 2)
      return false;
    if (v.every((n, i) => n === f.initial[i])) return true;
    const [x, z] = v,
      r = f.radius || 0.34;
    if (Math.abs(x) + r > halfW || Math.abs(z) + r > halfD || !allow(x, z, r)) return false;
    if (colliders.some((c) => x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ)) return false;
    return (
      !seats.some((seat) => seat !== f.seat && Math.hypot(x - seat.x, z - seat.z) < r + 0.28) &&
      ![...objects.values()].some(
        (other) => other !== f && !other.seat && Math.hypot(x - other.target.x, z - other.target.z) < r + other.radius
      )
    );
  }
  function apply(id, v) {
    if (!validate(id, v)) return false;
    const f = objects.get(id),
      [x, z, yaw] = v,
      delta = yaw - f.group.rotation.y;
    f.group.position.set(x, 0, z);
    f.group.rotation.y = yaw;
    f.group.updateMatrix();
    f.group.updateMatrixWorld(true);
    f.target.x = x;
    f.target.z = z;
    f.target.wz = z + ROOM_Z_OFFSET;
    if (f.seat) {
      f.seat.faceYaw += delta;
      if (Number.isFinite(f.seat.approachYaw)) f.seat.approachYaw += delta;
    }
    return true;
  }

  async function edit(id) {
    const f = objects.get(id);
    if (!f || carrying || carryPending || carriedVisuals.has(id)) return;
    if (hooks && !hooks.check('object:move', id)) return;
    const sharedLocks = getLocks();
    const playerGroup = player();
    if (isSeated() || ui.isOpen()) return;
    const key = keyPrefix + id;
    if (!(await sharedLocks.acquire(key))) {
      showToast(tr('objectMove.busy'));
      return;
    }
    const dialog = document.createElement('dialog');
    if (ui.isOpen() || isSeated()) {
      sharedLocks.release(key);
      return;
    }
    dialog.className = 'game-dialog';
    dialog.dataset.kind = 'object-move';
    dialog.setAttribute('aria-label', f.label);
    const title = document.createElement('h3');
    title.textContent = f.label;
    dialog.append(title);
    const draft = read(id);
    const inputs = ['X (m)', 'Z (m)', tr('objectMove.rotation')].map((label, i) => {
      const row = document.createElement('label');
      row.className = 'object-move-field';
      row.textContent = label;
      const input = document.createElement('input');
      input.type = 'number';
      input.step = i === 2 ? '15' : '0.1';
      input.value = String(i === 2 ? Math.round((draft[i] * 180) / Math.PI) : Math.round(draft[i] * 100) / 100);
      row.append(input);
      dialog.append(row);
      return input;
    });
    const preview = f.group.clone(true);
    const previewMaterials = new Set();
    preview.traverse((o) => {
      if (o.isMesh) {
        const make = (m) => {
          const c = m.clone();
          c.transparent = true;
          c.opacity = 0.38;
          c.depthWrite = false;
          previewMaterials.add(c);
          return c;
        };
        o.material = Array.isArray(o.material) ? o.material.map(make) : make(o.material);
      }
    });
    f.group.parent.add(preview);
    const status = document.createElement('p');
    dialog.append(status);
    function values() {
      return inputs.map((input, i) => (i === 2 ? (input.valueAsNumber * Math.PI) / 180 : input.valueAsNumber));
    }
    function refresh() {
      const v = values();
      preview.visible = v.every(Number.isFinite);
      if (!preview.visible) return;
      preview.position.set(v[0], 0, v[1]);
      preview.rotation.y = v[2];
      preview.updateMatrix();
      preview.updateMatrixWorld(true);
      const ok =
        validate(id, v) &&
        Math.hypot(v[0] - playerGroup.position.x, v[1] + ROOM_Z_OFFSET - playerGroup.position.z) >= 0.5;
      for (const m of previewMaterials) if (m.color) m.color.set(ok ? 0x66ddaa : 0xff5555);
      status.textContent = ok ? tr('objectMove.placeable') : tr('objectMove.notPlaceable');
    }
    inputs.forEach((input) => input.addEventListener('input', refresh));
    const controls = document.createElement('div');
    controls.className = 'object-move-controls';
    dialog.append(controls);
    for (const [label, i, delta] of [
      [tr('objectMove.back'), 1, -0.1],
      [tr('objectMove.front'), 1, 0.1],
      [tr('objectMove.left'), 0, -0.1],
      [tr('objectMove.right'), 0, 0.1],
      [tr('objectMove.rotateLeft'), 2, -15],
      [tr('objectMove.rotateRight'), 2, 15]
    ]) {
      const b = document.createElement('button');
      b.className = 'btn';
      b.textContent = label;
      b.onclick = () => {
        if (finishing) return;
        inputs[i].value = String(Math.round(((inputs[i].valueAsNumber || 0) + delta) * 100) / 100);
        refresh();
      };
      controls.append(b);
    }
    refresh();
    const actions = document.createElement('div');
    actions.className = 'game-dialog-actions';
    dialog.append(actions);
    function button(label, fn, className = 'btn') {
      const b = document.createElement('button');
      b.className = className;
      b.textContent = label;
      b.onclick = fn;
      actions.append(b);
      return b;
    }
    let finishing = false;
    const timer = setInterval(() => sharedLocks.renew(key), 1000);
    dialog.addEventListener(
      'close',
      () => {
        ui.close();
        clearInterval(timer);
        preview.removeFromParent();
        for (const m of previewMaterials) m.dispose();
        sharedLocks.release(key);
        dialog.remove();
      },
      { once: true }
    );
    dialog.addEventListener('cancel', (e) => {
      if (finishing) e.preventDefault();
    });
    // ダイアログの外（背景）をクリックしたら閉じる。中で押して外で離したときは閉じない
    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      );
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => (pressedOutside = outside(e)));
    dialog.addEventListener('click', (e) => {
      if (pressedOutside && outside(e) && !finishing) dialog.close();
      pressedOutside = false;
    });
    button(tr('objectMove.reset'), () => {
      f.initial.forEach((v, i) => (inputs[i].value = String(i === 2 ? (v * 180) / Math.PI : v)));
      refresh();
    });
    const cancel = button(tr('objectMove.cancel'), () => dialog.close());
    const save = button(
      tr('objectMove.confirm'),
      async () => {
        if (finishing) return;
        const v = values();
        if (
          isSeated() ||
          Math.hypot(v[0] - playerGroup.position.x, v[1] + ROOM_Z_OFFSET - playerGroup.position.z) < 0.5 ||
          !validate(id, v)
        ) {
          status.textContent = tr('objectMove.cannotPlaceHere');
          return;
        }
        finishing = true;
        save.disabled = cancel.disabled = true;
        if (!apply(id, v) || !(await flush(key))) showToast(tr('objectMove.syncFailed'));
        dialog.close();
      },
      'btn btn-blue'
    );
    if (document.pointerLockElement) document.exitPointerLock();
    ui.open();
    document.body.append(dialog);
    dialog.showModal();
  }

  // 持ち運び中は、置き終えるまで元の物を最後に置いた位置に残し、見た目だけの複製を動かす。
  // そのため、共有する位置が置けない位置になることはない
  const CARRY_DISTANCE = 0.72;
  const CARRY_REACH = 0.95;
  const LIFT_SECONDS = 0.9,
    LOWER_SECONDS = 0.8;
  const CARRY_LIFT = 0.32;
  let carrying = null;
  let carryPending = false;
  const carriedVisuals = new Map();
  const getCarry = () =>
    carrying && !carrying.finishing
      ? { id: carrying.id, yaw: carrying.yaw, phase: carrying.phase, t: carrying.t }
      : null;
  function validateCarry(value) {
    return value &&
      typeof value === 'object' &&
      objects.has(value.id) &&
      Number.isFinite(value.yaw) &&
      Math.abs(value.yaw) <= Math.PI
      ? {
          id: value.id,
          yaw: value.yaw,
          phase: ['lift', 'hold', 'lower'].includes(value.phase) ? value.phase : 'hold',
          t: Number.isFinite(value.t) ? Math.max(0, Math.min(1, value.t)) : 1
        }
      : null;
  }
  function advanceRemoteCarry(carry, age) {
    if (!carry || carry.phase === 'hold') return carry;
    const duration = carry.phase === 'lift' ? LIFT_SECONDS : LOWER_SECONDS;
    return { ...carry, t: Math.min(1, carry.t + Math.max(0, Math.min(0.15, age)) / duration) };
  }
  function carryPlacement(position, heading, offset) {
    return [
      position.x + Math.sin(heading) * CARRY_DISTANCE,
      position.z - ROOM_Z_OFFSET + Math.cos(heading) * CARRY_DISTANCE,
      wrapAngle(heading + offset)
    ];
  }
  function isCarried(id) {
    return carriedVisuals.has(id) || carrying?.id === id;
  }
  function isSeatCarried(seat) {
    if (!seat) return false;
    for (const [id, f] of objects) if (f.seat === seat) return isCarried(id);
    return false;
  }
  function carriedColliders() {
    return [...objects.values()]
      .filter((f) => !f.seat && !isCarried(f.id))
      .map((f) => ({
        minX: f.target.x - f.radius,
        maxX: f.target.x + f.radius,
        minZ: f.target.wz - f.radius,
        maxZ: f.target.wz + f.radius
      }));
  }
  const carryBusy = () =>
    !!carrying && (carrying.phase !== 'hold' || carrying.finishing);
  const smooth = (t) => {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  // 物の動きと、アバターの手の位置の両方で使う
  function sampleCarry(carry, position, heading) {
    const f = objects.get(carry?.id);
    if (!f) return null;
    const phase = carry.phase || 'hold',
      t = carry.t ?? 1;
    let [x, z, yaw] = carryPlacement(position, heading, carry.yaw);
    let y = position.y + f.lift,
      bend = 0,
      weight = 1;
    if (phase === 'lift') {
      const u = smooth((t - 0.28) / 0.72);
      const from = read(f.id);
      x = lerp(from[0], x, u);
      z = lerp(from[1], z, u);
      yaw = from[2] + wrapAngle(yaw - from[2]) * u;
      y *= u;
      bend = Math.sin(Math.PI * smooth(t)) * (f.gripHeight < 0.3 ? 0.75 : 0.48);
      weight = smooth(t / 0.24);
    } else if (phase === 'lower') {
      const u = smooth(t / 0.78);
      y *= 1 - u;
      bend = Math.sin(Math.PI * smooth(t)) * (f.gripHeight < 0.3 ? 0.75 : 0.48);
      weight = 1 - smooth((t - 0.78) / 0.22);
    }
    return { x, y, z, yaw, bend, weight, gripHeight: f.gripHeight, gripWidth: f.gripWidth, radius: f.radius };
  }
  function carryVisual(id, position, heading, carry) {
    const f = objects.get(id);
    if (!f) return;
    let entry = carriedVisuals.get(id);
    if (!entry) {
      const model = f.group.clone(true);
      model.visible = true;
      f.group.parent.add(model);
      entry = { model, original: f.group, wasVisible: f.group.visible };
      carriedVisuals.set(id, entry);
      f.group.visible = false;
    }
    const sample = sampleCarry(carry, position, heading);
    entry.model.position.set(sample.x, sample.y, sample.z);
    entry.model.rotation.y = sample.yaw;
    syncCarry?.(id, entry.model, entry.original);
    entry.model.updateMatrix();
    entry.model.updateMatrixWorld(true);
  }
  function removeCarryVisual(id) {
    const entry = carriedVisuals.get(id);
    if (!entry) return;
    entry.model.removeFromParent();
    entry.original.visible = entry.wasVisible;
    carriedVisuals.delete(id);
  }
  function updateCarry(remote = [], dt = 0) {
    const active = new Set();
    const c = carrying;
    if (c && !c.finishing) {
      if (c.invalid() || (c.self && c.locks.owner(c.key) !== c.self)) {
        cancelCarry();
      } else {
        c.locks.renew(c.key);
        if (c.phase === 'lift') {
          c.t = Math.min(1, c.t + dt / LIFT_SECONDS);
          c.player.rotation.y += wrapAngle(c.heading - c.player.rotation.y) * Math.min(1, dt * 12);
          if (c.t === 1) {
            c.player.rotation.y = c.heading;
            c.phase = 'hold';
          }
        } else if (c.phase === 'lower') {
          c.t = Math.min(1, c.t + dt / LOWER_SECONDS);
          if (c.t === 1) {
            void commitPlacement(c);
          }
        }
        if (!c.finishing) {
          active.add(c.id);
          carryVisual(c.id, c.player.position, c.player.rotation.y, c);
        }
      }
    }
    for (const item of remote) {
      if (active.has(item.id)) continue;
      active.add(item.id);
      carryVisual(item.id, item.position, item.heading, item);
    }
    for (const id of carriedVisuals.keys()) if (!active.has(id)) removeCarryVisual(id);
  }
  async function beginCarry(id) {
    const f = objects.get(id);
    if (!f || carrying || carryPending || carriedVisuals.has(id)) return;
    if (hooks && !hooks.check('object:move', id)) return;
    carryPending = true;
    let locked = false;
    const locks = getLocks();
    const key = keyPrefix + id;
    try {
      const playerGroup = player();
      const self = locks.self();
      const invalid = () => locks.self() !== self || isSeated() || ui.isOpen() || !canCarry();
      const nearby = () =>
        Math.hypot(f.target.x - playerGroup.position.x, f.target.wz - playerGroup.position.z) < CARRY_REACH;
      if (invalid() || !nearby()) return;
      locked = await locks.acquire(key);
      if (!locked) {
        showToast(tr('objectMove.busy'));
        return;
      }
      if (invalid() || !nearby() || (self && locks.owner(key) !== self) || carriedVisuals.has(id)) return;
      const heading = Math.atan2(f.target.x - playerGroup.position.x, f.target.wz - playerGroup.position.z);
      carrying = {
        id,
        key,
        locks,
        self,
        player: playerGroup,
        invalid,
        flush,
        yaw: wrapAngle(f.group.rotation.y - heading),
        heading,
        phase: 'lift',
        t: 0,
        finishing: false
      };
      locked = false;
      carryVisual(id, playerGroup.position, playerGroup.rotation.y, carrying);
      showToast(tr('objectMove.carryStart'));
    } finally {
      carryPending = false;
      if (locked) locks.release(key);
    }
  }
  function rotateCarry(angle) {
    if (carrying?.phase === 'hold' && !carrying.finishing)
      carrying.yaw = wrapAngle(carrying.yaw + angle);
  }
  function canPlaceCarry() {
    const c = carrying;
    if (!c || c.finishing || c.phase !== 'hold' || c.invalid()) return false;
    return validate(c.id, carryPlacement(c.player.position, c.player.rotation.y, c.yaw));
  }
  async function placeCarry() {
    const c = carrying;
    if (!c || c.finishing || c.phase !== 'hold') return;
    if ((c.self && c.locks.owner(c.key) !== c.self) || c.invalid()) {
      cancelCarry();
      return;
    }
    const v = carryPlacement(c.player.position, c.player.rotation.y, c.yaw);
    if (!validate(c.id, v)) {
      showToast(tr('objectMove.cannotPlace'));
      return;
    }
    c.phase = 'lower';
    c.t = 0;
    c.placement = v;
  }
  async function commitPlacement(c) {
    if (carrying !== c || c.finishing) return;
    const v = c.placement;
    if (!validate(c.id, v)) {
      c.phase = 'hold';
      c.t = 1;
      showToast(tr('objectMove.cannotPlace'));
      return;
    }
    c.finishing = true;
    const previous = read(c.id);
    removeCarryVisual(c.id);
    try {
      if (!apply(c.id, v) || !(await c.flush(c.key))) {
        apply(c.id, previous);
        showToast(tr('objectMove.syncFailed'));
      }
    } finally {
      if (carrying === c) carrying = null;
      c.locks.release(c.key);
    }
  }
  function cancelCarry() {
    const c = carrying;
    if (!c || c.finishing) return false;
    carrying = null;
    removeCarryVisual(c.id);
    c.locks.release(c.key);
    return true;
  }
  return {
    read,
    validate,
    apply,
    edit,
    CARRY_DISTANCE,
    CARRY_REACH,
    CARRY_LIFT,
    getCarry,
    validateCarry,
    advanceRemoteCarry,
    carryPlacement,
    isCarried,
    isSeatCarried,
    carriedColliders,
    carryBusy,
    sampleCarry,
    updateCarry,
    beginCarry,
    rotateCarry,
    canPlaceCarry,
    placeCarry,
    cancelCarry
  };
}
