// context.entities。物を置き、操作の案内・実行・表示・共有をまとめて受け持つ。
// 通信は connect() に渡された通信路を使う。なければ1人で動く。
import * as THREE from 'three';
import { resolvePalm } from '../../avatar/hand-item.js';
import { pointOf } from '../point.js';
import { EntityWorld, followPosition, isPlain, TICK, toLocal, toWorld } from './entity-world.js';
import { sameSnapshot, viewSnapshot } from './view-changes.js';
import { EntityClient, EntityHost } from './entity-session.js';
import { Motion } from './motion.js';
import { spatialSound } from '../../avatar/footsteps.js';
import { ObjectView } from './object-view.js';
import { createViewButtons } from './view-buttons.js';
import { colliderFromObject } from '../collider.js';
import { seatsOf } from '../seats-of.js';
import { worldYaw } from '../shape-probe.js';
import { attachSeat } from '../world-object.js';

const LOCAL = 'local';
const MAX_STEPS = 33;
const HAND_ITEM = 'entity'; // 手に物を持っていることを、ほかの持ち物（player.handItems）へ示す名前
const CAMERA_GAP = 0.1; // interior() の壁からカメラまで空ける距離（m）
const GRIP_DEPTH = 0.025; // 手のひらの面から、握った物の中心まで（m）

function checkOptions(api, unknown) {
  const names = Object.keys(unknown);
  if (names.length) throw new Error(`${api}: 知らない項目 ${names.join('・')} があります`);
}

export function createEntityService({ hooks, registries, scene, camera = () => null, player: getPlayer, t = (key) => key, notify = () => {}, invalidate = () => {} }) {
  const world = new EntityWorld({ seed: Math.trunc(Math.random() * 0xffffffff) });
  const placed = new Map(); // id → { object, view, motion, label, prompts, dirty }
  const types = new Map(); // 種類 → define の指定
  let revision = 0; // placed に反映した world.revision
  const points = new Map(); // 名前 → 自分の体の点を返す関数
  const hand = new THREE.Vector3();
  let transport = null;
  let session = null;
  let role = null;
  let selfId = LOCAL;
  let waiting = 0; // まだ刻みになっていない時間
  let ahead = 0; // 描画で先に進めた時間。次の simulation:tick から引く
  let queue = []; // [{ action, resolve }]

  // 自分の体の位置と、物が付いて動ける点
  function currentPose() {
    const player = getPlayer();
    if (!player?.group) return null;
    const { position: { x, y, z }, rotation } = player.group;
    const yaw = rotation.y;
    const rig = player.poseContext?.()?.rig;
    const bone = rig?.rightHand;
    if (bone?.isObject3D) {
      bone.getWorldPosition(hand);
      // 手首ではなく、握った指の内側に合わせる
      const palm = resolvePalm(rig);
      if (palm) hand.addScaledVector(palm.direction, palm.offset);
      if (palm?.palm) hand.addScaledVector(palm.palm, GRIP_DEPTH);
    }
    else hand.set(x + Math.sin(yaw) * 0.65, y + 1, z + Math.cos(yaw) * 0.65);
    const own = { rightHand: { x: hand.x, y: hand.y, z: hand.z } };
    for (const [name, read] of points) {
      const at = read();
      if (at) own[name] = { x: at.x, y: at.y, z: at.z };
    }
    const ride = rideOf(player);
    return { position: { x, y, z }, yaw, points: own, room: player.rooms?.currentId?.() ?? null, ...(ride && { ride }) };
  }

  // 表示している物の位置と向き。参加者は、見えている物の上に立つ
  const shownPose = (view) => {
    view.updateWorldMatrix(true, false);
    const { x, y, z } = new THREE.Vector3().setFromMatrixPosition(view.matrixWorld);
    return { position: { x, y, z }, yaw: worldYaw(view) };
  };
  // 乗っている物と、その物から見た自分の位置 { id, position, yaw }。乗っていなければ null
  function rideOf(player) {
    for (let at = player?.movement?.ridePart?.(); at; at = at.parent) {
      const entry = at instanceof ObjectView && placed.get(at.object.id);
      if (!entry || entry.view !== at) continue;
      const { position: { x, y, z }, rotation } = player.group;
      return { id: at.object.id, ...toLocal(shownPose(at), { position: { x, y, z }, yaw: rotation.y }) };
    }
    return null;
  }

  const roomRegistry = () => registries.has('room') ? registries.of('room') : null;
  const currentRoom = () => getPlayer()?.rooms?.currentId?.() ?? null;
  const roomForParent = (parent) => {
    if (!parent) return null;
    for (const [id, room] of roomRegistry()?.entries?.() ?? []) {
      if (!room.group) continue;
      for (let node = parent; node; node = node.parent) if (node === room.group) return id;
    }
    return null;
  };
  const resolveRoom = (room, parent) => {
    const value = room === undefined ? roomForParent(parent) : room;
    if (value !== null && (typeof value !== 'string' || !value || value.length > 256))
      throw new TypeError('entities: room は null または Room id で指定してください');
    return value;
  };
  const roomMatches = (object, room = currentRoom()) => object.room === null || object.room === room;
  const visibleInTree = (node) => {
    for (let at = node; at; at = at.parent) if (at.visible === false) return false;
    return true;
  };
  function parentFor(object, parent) {
    if (parent !== undefined) return parent;
    return (object.room !== null ? roomRegistry()?.get(object.room)?.group : null) ?? scene;
  }
  function insideRoomGroup(parent, group) {
    if (!group) return false;
    for (let at = parent; at; at = at.parent) if (at === group) return true;
    return false;
  }

  const corrected = (differences) => {
    for (const [id, difference] of Object.entries(differences)) placed.get(id)?.motion.corrected(difference);
  };
  function syncRole() {
    const next = !transport?.isConnected() ? 'solo'
      : transport.isHost() ? `host ${transport.selfId()}` : `guest ${transport.selfId()} ${transport.hostId()}`;
    if (next === role) return;
    role = next;
    session?.dispose?.();
    world.setAuthority(!next.startsWith('guest'));
    for (const { id } of world.players) world.leave(id);
    selfId = next === 'solo' ? LOCAL : transport.selfId();
    session = next.startsWith('guest')
      ? new EntityClient(world, { id: selfId, send: (message) => transport.send(null, message), onRefused: refused, onCorrected: corrected })
      : new EntityHost(world, { id: selfId, send: (to, message) => transport?.send(to, message) });
  }
  const refused = (reason) => notify(t(reason));

  // 当たり判定。設計（static collider / place・define の collider）で
  // 物ごとに 'soft'・'hard'・'none' を決める。位置と状態は共有データが正本で、形は毎回読む。
  // 柔らかい物は押し合ってすり抜けられるが、共有位置は勝手に動かさない（権威を壊さない）
  function entityCollider(object) {
    let last = { mode: 'none' }, failed = false;
    // 状態から決める関数の失敗で、移動の計算ごと止めない。最後に決まった形を使う
    const spec = () => {
      try { last = object.colliderSpec; } catch (error) {
        if (!failed) console.error(error);
        failed = true;
      }
      return last;
    };
    const at = () => object.position;
    const half = () => {
      const s = spec();
      return s.size ? [s.size[0] / 2, s.size[1] / 2] : [s.radius ?? 0.35, s.radius ?? 0.35];
    };
    const shape = {
      get mode() { return spec().mode; },
      get softness() { return spec().softness ?? 0.5; },
      get round() { return !spec().size; },
      get blocksInteraction() { return spec().mode !== 'soft'; },
      get minX() { return at().x - half()[0]; },
      get maxX() { return at().x + half()[0]; },
      get minZ() { return at().z - half()[1]; },
      get maxZ() { return at().z + half()[1]; },
      get minY() { return at().y; },
      get height() { return at().y + (spec().height ?? 1); },
      get topY() {
        const s = spec();
        return s.mode === 'hard' && s.top !== false ? at().y + (s.height ?? 1) : undefined;
      }
    };
    object.bind(shape);
    const shapes = [shape];
    return hooks.append('player:colliders', (context = {}) => {
      const room = Object.hasOwn(context, 'room') ? context.room : currentRoom();
      return roomMatches(object, room) && spec().mode !== 'none' ? shapes : null;
    });
  }

  // 見た目の solid() で指定した部品の当たり判定。物の colliders に入れ、自分の操作の見通しから除く（interaction-reach.js）
  function solidColliders(object, view) {
    const solids = [...view?.solids ?? []].map(([part, { top }]) => {
      if (!insideRoomGroup(part, view)) throw new Error(`${view.name}: solid の部品が見た目の中にありません。add で加えてください`);
      return { part, collider: object.addCollider(colliderFromObject(part, { top, follow: true })) };
    });
    if (!solids.length) return () => {};
    const off = hooks.append('player:colliders', (context = {}) => {
      const room = Object.hasOwn(context, 'room') ? context.room : currentRoom();
      return roomMatches(object, room) ? solids.filter(({ part }) => shownIn(part, view)).map(({ collider }) => collider) : null;
    });
    return () => {
      off();
      for (const { collider } of solids) object.colliders.splice(object.colliders.indexOf(collider), 1);
    };
  }
  // 見た目の interior() の中に頭がある間、カメラをその中に収める
  function viewInteriors(object, view) {
    if (!view?.interiors?.length) return () => {};
    const inside = new THREE.Vector3(), local = new THREE.Vector3();
    return hooks.filter('camera:clamp', (camera, head) => {
      if (!roomMatches(object) || !shownIn(view, view)) return camera;
      view.updateWorldMatrix(true, false);
      view.worldToLocal(inside.copy(head));
      const found = view.interiors.find(({ size: [w, h, d], at: [x, y, z] }) =>
        Math.abs(inside.x - x) <= w / 2 && Math.abs(inside.z - z) <= d / 2 && inside.y >= y && inside.y <= y + h);
      if (!found) return camera;
      const { size: [w, h, d], at: [x, y, z] } = found;
      const keep = (value, low, length) => {
        const gap = Math.min(CAMERA_GAP, length / 2);
        return THREE.MathUtils.clamp(value, low + gap, low + length - gap);
      };
      view.worldToLocal(local.copy(camera));
      local.set(keep(local.x, x - w / 2, w), keep(local.y, y, h), keep(local.z, z - d / 2, d));
      return camera.copy(view.localToWorld(local));
    });
  }
  // 見た目の seat() で指定した部品の座席。部品に付いて動く
  function viewSeats(id, object, view) {
    const offs = [];
    for (const part of view?.seatParts?.keys() ?? [])
      if (!insideRoomGroup(part, view)) throw new Error(`${view.name}: seat の部品が見た目の中にありません。add で加えてください`);
    for (const [part, { facing, top, offset, ...spec }] of view?.seatParts ?? []) {
      const base = shownPose(view), [sin, cos] = [Math.sin(base.yaw), Math.cos(base.yaw)];
      const seats = seatsOf(part, {
        ...spec, offset: [cos * offset[0] + sin * offset[1], cos * offset[1] - sin * offset[0]],
        facing: facing === undefined ? undefined : facing + base.yaw, top: top === undefined ? undefined : top + base.position.y,
        ...(spec.approachYaw !== undefined && { approachYaw: spec.approachYaw + base.yaw })
      });
      const partYaw = worldYaw(part);
      for (const { x, wz, seatY, faceYaw, approachYaw = faceYaw } of seats) {
        const seat = attachSeat({
          anchor: part, local: part.worldToLocal(new THREE.Vector3(x, seatY, wz)),
          localYaw: faceYaw - partYaw, localApproachYaw: approachYaw - faceYaw
        });
        Object.defineProperty(seat, 'room', { enumerable: true, get: () => object.room ?? undefined });
        offs.push(registries.register('seat', `${id}-seat-${offs.length + 1}`, { seat: object.bind(seat) }));
        object.seats.push(seat);
        offs.push(() => object.seats.splice(object.seats.indexOf(seat), 1));
      }
    }
    return () => { for (const off of offs) off(); };
  }
  // 部品から見た目までの間で、隠されていないか
  const shownIn = (part, view) => {
    for (let at = part; at; at = at.parent) {
      if (at.visible === false) return false;
      if (at === view) return true;
    }
    return false;
  };

  // 物の表示を始める。取り除く関数を返す
  function show(id, object, { view = null, parent, label = '', prompts = true, onChange = null, type } = {}) {
    const entry = { object, view, mount: null, motion: new Motion(object.position), matrix: new THREE.Matrix4(), label, prompts, dirty: true, onChange, type,
      reads: new Set(), // 前回の update で状態を読んだ物の id
      offCollider: null, offSolids: null, offInteriors: null, offSeats: null, held: null, // 自分の手にある間の表示位置
      seen: onChange && type === undefined ? stateText(object) : null };
    for (const { action, value, label: name, wheel } of view?.buttons?.values() ?? []) {
      const entry = world.actionOf(id, action), button = `entities.place('${id}'): button${name && `（${name}）`}`;
      if (!entry) throw new Error(`${button} の操作 ${action} が static actions にありません`);
      const { accepts } = entry.spec;
      if (typeof wheel === 'string' && ![1, -1].every((step) => world.actionOf(id, wheel)?.spec.accepts?.(step)))
        throw new Error(`${button} の wheel の操作 ${wheel} は、static actions に置き、accepts で 1 と -1 を受け付けてください`);
      // 押しても必ず断られる組み合わせは、置くときに知らせる。関数で決まる値は、押すまで分からない
      if (typeof value === 'function') continue;
      if (!accepts && value !== null) throw new Error(`${button} は値 ${JSON.stringify(value)} を渡しますが、操作 ${action} に accepts がありません`);
      if (accepts && !accepts(value)) throw new Error(`${button} の値 ${JSON.stringify(value)} を、操作 ${action} の accepts が受け付けません`);
    }
    const targetParent = parentFor(object, parent);
    const roomGroup = object.room === null ? null : roomRegistry()?.get(object.room)?.group;
    let viewParent = targetParent;
    try {
      if (view) {
        if (!targetParent?.add)
          throw new Error("entities.place('" + id + "'): view の parent は THREE の Group / Scene にしてください");
        // Keep room scope separate from the View's own visible state when a custom parent
        // is outside the matching Room group, or the Room has no presentation group.
        if (object.room !== null && !insideRoomGroup(targetParent, roomGroup)) {
          entry.mount = new THREE.Group();
          targetParent.add(entry.mount);
          viewParent = entry.mount;
        }
        if (!viewParent?.add || typeof viewParent.worldToLocal !== 'function')
          throw new Error("entities.place('" + id + "'): view の parent は THREE の Group / Scene にしてください");
        view.name ||= id; // 配置の検査などで、どの物かを示す
        viewParent.add(view);
        view.soundOutput = (sound, range, loop) => {
          const at = view.getWorldPosition(new THREE.Vector3()), eye = camera(), ear = getPlayer()?.group?.position;
          eye?.updateWorldMatrix(true, false);
          const spatial = eye && ear ? spatialSound(at, ear, new THREE.Vector3().setFromMatrixColumn(eye.matrixWorld, 0), { range }) : { gain: 1, pan: 0 };
          hooks.emit('object:sound', { object, sound, at, spatial, ...(loop && { loop }) });
        };
        view.position.copy(object.position);
        viewParent.worldToLocal(view.position);
        view.rotation.y = object.yaw;
        if (entry.mount) entry.mount.visible = roomMatches(object);
      }
      entry.offCollider = entityCollider(object);
      entry.offSolids = solidColliders(object, view);
      entry.offInteriors = viewInteriors(object, view);
      entry.offSeats = viewSeats(id, object, view);
      placed.set(id, entry);
    } catch (error) {
      entry.offCollider?.();
      entry.offSolids?.();
      entry.offInteriors?.();
      entry.offSeats?.();
      entry.mount?.removeFromParent?.();
      view?.removeFromParent?.();
      throw error;
    }
    invalidate();
  }
  function hide(id) {
    const entry = placed.get(id);
    if (!entry) return false;
    // Invalidate the presentation identity before running user-overridable cleanup.
    placed.delete(id);
    const failures = [];
    const attempt = (cleanup) => {
      try { cleanup(); } catch (error) { failures.push(error); }
    };
    attempt(() => { for (const sound of entry.view?.loops ?? []) entry.view.loopSound(sound, { volume: 0 }); });
    attempt(() => entry.offCollider?.());
    attempt(() => entry.offSolids?.());
    attempt(() => entry.offInteriors?.());
    attempt(() => entry.offSeats?.());
    attempt(() => entry.mount?.removeFromParent());
    attempt(() => entry.view && buttons.forget(entry.view));
    attempt(() => entry.view?.removeFromParent());
    attempt(() => entry.view?.dispose());
    attempt(invalidate);
    if (failures.length)
      throw new AggregateError(failures, `entities: '${id}' の表示とColliderを完全に解放できませんでした`);
    return true;
  }
  // ルールやほかの参加者が増減させた物を、表示に反映する
  function syncSpawned() {
    if (revision === world.revision) return;
    revision = world.revision;
    for (const [id, { object, type }] of [...placed]) {
      if (type === undefined || world.object(id) === object) continue;
      hide(id);
      attempt(() => types.get(type)?.onRemove?.(object));
    }
    for (const object of world.objects) {
      const { id } = object;
      if (placed.has(id)) continue;
      const type = world.typeOf(id), options = types.get(type);
      show(id, object, { ...options, type, view: attempt(() => options.view?.(object)) ?? null });
    }
  }
  const attempt = (run) => { try { return run(); } catch (error) { console.error(error); } };
  // 付いている物は、親が動いたときも変化とみなす
  const stateText = (object) => JSON.stringify([world.dataFor(object.id), world.revealedAt(object.id), object.parent && [object.position, object.yaw]]);

  function step() {
    const pose = currentPose() ?? { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} };
    const requests = queue.splice(0, 8);
    const results = session.step({ pose, actions: requests.map(({ action }) => action) });
    requests.forEach(({ resolve }, i) => {
      const { ok, reason, id, later } = results[i];
      // Host だけが判定できる操作は、結果が届いてから返す
      if (later) { later.then(resolve); return; }
      // Client の拒否は、Host の確定した結果で知らせる
      if (!ok && (!(session instanceof EntityClient) || !session.ready)) refused(reason);
      resolve({ ok, ...(reason && { reason }), ...(id && { object: world.object(id) }) });
    });
    syncSpawned();
    for (const entry of placed.values()) {
      const { object, motion } = entry;
      if (world.changed.has(object.id) || object.parent || motion.moving) motion.stepped(object.position);
      if (object.parent && entry.view && entry.view.rotation.y !== object.yaw) entry.dirty = true;
    }
    if (world.changed.size) for (const [id, entry] of placed)
      if (world.changed.has(id) || [...entry.reads].some((read) => world.changed.has(read))) entry.dirty = true;
    if (world.changed.size) invalidate();
    const ids = new Set(world.changed);
    if (ids.size) for (const { object } of placed.values()) if (object.parent) ids.add(object.id);
    world.changed.clear();
    for (const id of ids) notifyChange(placed.get(id));
  }
  function notifyChange(entry) {
    if (!entry?.onChange) return;
    const text = stateText(entry.object);
    if (text === entry.seen) return;
    entry.seen = text;
    attempt(() => entry.onChange(entry.object));
  }
  const updateRoomPresentation = () => {
    let changed = false;
    for (const entry of placed.values()) {
      if (!entry.mount) continue;
      const visible = roomMatches(entry.object);
      if (entry.mount.visible !== visible) {
        entry.mount.visible = visible;
        changed = true;
      }
    }
    if (changed) invalidate();
  };
  hooks.on('room:enter', updateRoomPresentation);
  hooks.on('room:leave', updateRoomPresentation);

  function advance(dt) {
    waiting = Math.min(waiting + dt, MAX_STEPS * TICK);
    while (waiting >= TICK) { waiting -= TICK; step(); }
  }
  hooks.on('simulation:tick', (dt, { interrupted = false } = {}) => {
    if (!placed.size && !types.size) return;
    syncRole();
    if (session instanceof EntityHost && transport?.isConnected()) session.retain(transport.members());
    const rest = interrupted ? 0 : dt - ahead;
    ahead = interrupted ? 0 : Math.max(0, -rest);
    advance(Math.max(0, rest));
  });

  // 自分が持つ物と、それに付いている物は、今の手の位置に合わせる
  function heldPose(object) {
    let root = object;
    while (root.parent) root = root.parent;
    const { following } = root;
    if (following?.player !== selfId) return null;
    const pose = currentPose(), point = pose?.points[following.point];
    if (!point) return null;
    const held = { position: followPosition(point, pose.yaw, following), yaw: pose.yaw };
    return root === object ? held : toWorld(held, toLocal(root, object));
  }
  const rootFollowing = (object) => {
    while (object.parent) object = object.parent;
    return object.following;
  };
  function placeView(entry, position, yaw) {
    const { object, view } = entry, turn = object.following?.turn;
    view.position.copy(position);
    view.parent?.worldToLocal(view.position);
    view.rotation.y = yaw;
    if (turn) view.rotation.set(turn[0], yaw + turn[1], turn[2], 'YXZ');
    else if (entry.turned) view.rotation.set(0, yaw, 0);
    entry.turned = Boolean(turn);
  }
  // frame は描画の後に呼ばれる。歩く間や乗り物の上で、持っている物が手から遅れないよう、描く直前の手の位置へ合わせる
  hooks.on('player:render', () => {
    for (const entry of placed.values()) {
      const { object, view } = entry;
      if (!view || rootFollowing(object)?.player !== selfId || !roomMatches(object) || !visibleInTree(view.parent)) continue;
      const held = heldPose(object);
      if (!held) continue;
      placeView(entry, held.position, held.yaw);
      entry.held = held.position;
    }
  }, { active: () => false });
  // 見た目を持たない物（ゲームの進行など）は、描画を必要としない
  const needsFrame = () => {
    for (const { object, motion, view, dirty } of placed.values())
      if (view && roomMatches(object) && visibleInTree(view.parent) && (dirty || object.following || motion.moving || view.animating())) return true;
    return false;
  };
  hooks.on('frame', (dt) => {
    // simulation:tick は描画より間隔が長く、ばらつく。動く物を滑らかに見せるため、描画のたびに時間を進める
    if (needsFrame()) {
      syncRole();
      ahead += dt;
      advance(dt);
    }
    for (const entry of placed.values()) {
      const { object, motion, view } = entry;
      if (entry.mount) entry.mount.visible = roomMatches(object);
      if (!view || !roomMatches(object) || !visibleInTree(view.parent)) continue;
      const following = rootFollowing(object);
      if (!entry.dirty && !following && !motion.moving && !view.animating()) continue;
      let position = motion.sample(Math.min(1, waiting / TICK), dt);
      let yaw = object.yaw;
      const held = following?.player === selfId && heldPose(object);
      if (held) ({ position, yaw } = held);
      else if (entry.held) position = motion.continueFrom(entry.held, position);
      entry.held = held ? position : null;
      placeView(entry, position, yaw);
      // 部品の位置も今の位置に合わせる。合わせないと、次の描画の前に行う押す部品の判定が、1フレーム前の場所を調べる
      view.updateMatrix();
      if (!view.matrix.equals(entry.matrix)) {
        entry.matrix.copy(view.matrix);
        view.updateMatrixWorld();
      }
      entry.reads.clear();
      // 物が動いている間は、変化を調べなくても次のフレームで呼ばれる
      const checks = view.animating === ObjectView.prototype.animating && !motion.moving && !following;
      const before = checks && viewSnapshot(view);
      world.watch(entry.reads, () => view.update(dt));
      // 補間の途中で止めず、最後の位置まで描く。animating() のない見た目は、変化しなくなるまで続ける
      entry.dirty = motion.moving || (checks && !sameSnapshot(before, viewSnapshot(view)));
    }
  }, { active: needsFrame });

  // 乗っている物が別の部屋へ移ったら、自分も同じ部屋へ移る。位置は変えないため、つながった空間なら途切れずに見える
  const nextRoom = () => {
    const ride = rideOf(getPlayer()), room = ride && world.object(ride.id)?.room;
    return room && room !== currentRoom() && roomRegistry()?.get(room) ? room : null;
  };
  hooks.on('player:before-update', () => {
    const room = nextRoom();
    if (room) getPlayer().rooms?.enter?.(room);
  }, { active: () => nextRoom() !== null });

  // 右手に物を持つ間は、腕を前へ出して握る
  let holding = 0;
  const holdsItem = () => {
    for (const { object } of placed.values()) {
      const { following } = object;
      if (following?.player === selfId && following.point === 'rightHand' && following.arm !== false) return true;
    }
    return false;
  };
  hooks.on('frame', (dt) => {
    const target = Number(holdsItem());
    const hands = getPlayer()?.handItems;
    if (target) hands?.claim(HAND_ITEM);
    else hands?.release(HAND_ITEM);
    holding = THREE.MathUtils.damp(holding, target, 12, dt);
    if (Math.abs(holding - target) < 0.001) holding = target;
  }, { active: () => holding !== Number(holdsItem()) });
  hooks.filter('player:pose-context', (pose) => holding > 0 ? { ...pose, heldRight: Math.max(pose.heldRight ?? 0, holding) } : pose);

  // 見た目の部品を直接押す操作
  const entryOf = (view) => placed.get(view.object.id);
  // 自分が操作した場所を知らせる。アバターが手を伸ばす。手の中の物を扱うときは知らせない
  const SHOULDER = 1.15; // 立った人の手が自然に届く高さ（m）
  const touched = (object, action, at = null) => {
    const body = getPlayer()?.group?.position;
    if (!body || rootFollowing(object)?.player === selfId) return;
    const view = placed.get(object.id)?.view;
    if (!at) {
      // 見た目のうち、手を出した所に最も近い点
      at = new THREE.Vector3(body.x, body.y + SHOULDER, body.z);
      const box = view && new THREE.Box3().setFromObject(view);
      if (box && !box.isEmpty()) box.clampPoint(at, at);
      else at.copy(object.position);
      if (Math.hypot(at.x - body.x, at.z - body.z) < 0.05) return;
    }
    hooks.emit('object:use', { object, action, at, hand: holdsItem() ? 'left' : 'right' });
  };
  const pressButton = ({ object }, { part, action, value, sound }, at) => {
    touched(object, action, at ?? part.getWorldPosition(new THREE.Vector3()));
    if (sound) hooks.emit('object:press', { object, part, action, sound, at: part.getWorldPosition(new THREE.Vector3()) });
    return perform(object, action, typeof value === 'function' ? value() : value);
  };
  // 押す部品の中央の世界座標
  const centers = new WeakMap(); // 部品 → 部品を基準にした中央
  const partCenter = (part) => {
    if (!centers.has(part)) {
      part.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(part);
      centers.set(part, box.isEmpty() ? new THREE.Vector3() : part.worldToLocal(box.getCenter(new THREE.Vector3())));
    }
    return part.localToWorld(centers.get(part).clone());
  };
  // 届く距離は体から部品までで決める。規則の側は物の位置しか知らないため、部品までのずれを伝える
  world.partDistance = (id, name) => {
    const view = placed.get(id)?.view;
    if (!view?.buttons?.size) return 0;
    const origin = view.getWorldPosition(new THREE.Vector3());
    return Math.max(0, ...[...view.buttons.values()].filter(({ action, wheel }) => action === name || wheel === name).map(({ part }) => partCenter(part).distanceTo(origin)));
  };
  const buttons = createViewButtons({
    hooks, camera, invalidate,
    *views() {
      for (const { view, object } of placed.values())
        if (view?.buttons?.size && roomMatches(object)) yield view;
    },
    reachOf(view, { action }) {
      const { id } = view.object;
      return entryOf(view)?.view === view && world.offers(selfId, id, action) ? world.actionOf(id, action).spec.reach : null;
    },
    clear: (view, point) => getPlayer()?.interaction?.hasClearReach?.({ target: point, worldObject: view.object }) ?? true,
    press: pressButton,
    tooFar: () => refused('object.too-far')
  });
  // 狙っている部品は、操作 interact（キー・ゲームパッド）でも押せる
  registries.register('interactable', 'entity-buttons', {
    stage: 'first',
    action() {
      const { hovered } = buttons;
      if (!hovered) return null;
      const { view, button, point } = hovered;
      const { part, spec } = world.actionOf(view.object.id, button.action);
      const label = button.label || entryOf(view)?.label;
      const wheel = button.wheel && globalThis.matchMedia?.('(pointer: fine)').matches ? ` ${t('object.wheel')}` : '';
      return {
        group: 'button', key: `${view.object.id} ${button.action} ${label}`, worldObject: view.object, target: point,
        verb: t(typeof spec.label === 'function' ? spec.label(part) : spec.label ?? button.action), name: `${label ? t(label) : ''}${wheel}`,
        reach: spec.reach, approach: false, run: () => pressButton(view, button, point.clone())
      };
    }
  });

  // held が true なら、自分が手に持っている物の操作。手の中の物は常に最も近いため、周りの物の操作を優先する
  const objectActions = (held) => {
    const list = [];
    for (const { id, part, name, spec } of world.actionsFor(selfId)) {
      const { label, prompts, view, object } = placed.get(id);
      if ((rootFollowing(object)?.player === selfId) !== held) continue;
      if (prompts === false || (typeof prompts === 'function' && !prompts())) continue;
      // 値を渡さない部品のボタンがあれば、それを押したのと同じ扱いにする
      const buttons = [...view?.buttons?.values() ?? []].filter((each) => each.action === name);
      const button = buttons.find((each) => each.value === null);
      const { x, y, z } = button ? partCenter(button.part) : object.position;
      const parts = buttons.map(({ part }) => part); // 押す部品がすべて隠れている操作は、案内しない
      list.push({
        group: id, key: name, worldObject: object, target: { x, y, z }, name: label ? t(label) : '',
        verb: t(typeof spec.label === 'function' ? spec.label(part) : spec.label ?? name),
        reach: spec.reach,
        available: () => roomMatches(object) && (!view || visibleInTree(view)) && (!parts.length || parts.some(visibleInTree)),
        run() {
          if (button) return pressButton(view, button);
          touched(object, name);
          return perform(id, name);
        }
      });
    }
    return list;
  };
  registries.register('interactable', 'entities', { action: () => objectActions(false) });
  registries.register('interactable', 'entities-held', { stage: 'fallback', action: () => objectActions(true) });

  // 操作を実行する。自分の画面での結果 { ok, reason? } を返す。
  // ほかの参加者と競合した場合は、後から届く確定した状態に合わせて戻る
  function perform(target, name, value = null) {
    const id = typeof target === 'string' ? target : target?.id;
    if (!placed.has(id)) return Promise.resolve({ ok: false, reason: 'object.unavailable' });
    // 参加中かどうかで結果が変わらないよう、いつも送れる形にしてから渡す
    return request({ id, name, ...(value !== null && { value }) });
  }
  const request = (action) => new Promise((resolve) => {
    queue.push({ action: JSON.parse(JSON.stringify(action)), resolve });
  });

  // place で指定した位置・向き・部屋。保存した後に作品の配置を直しても、動かしていない物が古い位置へ戻らないようにする
  const homes = new Map();
  const atHome = (id) => {
    const { position, yaw, following, parent, room } = world.dataFor(id), home = homes.get(id);
    return !following && !parent && room === home.room && yaw === home.yaw && ['x', 'y', 'z'].every((axis) => position[axis] === home.position[axis]);
  };

  return {
    // 物を置く。取り除く関数を返す
    //   state: 最初の状態の上書き（保存した内容の復元など）。参加中の部屋では、届いた状態が優先する
    //   view: ObjectView。parent: 見た目を入れる three.js の親（省略時は scene）
    //   label: 案内に出す名前。prompts: false か、案内を出すかを返す関数
    //   onChange(object): 状態か位置が変わったときに呼ばれる。自分の操作、ほかの参加者の操作、途中参加で
    //     届いた状態を区別しない。見た目のない物で、状態に画面を合わせるために使う
    //   collider: 当たり判定の上書き（'soft'・'hard'・'none'・{ mode, radius, height, softness } か、
    //     状態から決める関数 (object) => 指定）
    //   reach: この物のすべての操作の、届く距離（m）。static actions の reach より優先する
    place(id, object, { position, yaw, state, view, parent, room, label, prompts, onChange, collider, reach, ...unknown } = {}) {
      checkOptions(`entities.place('${id}')`, unknown);
      const assignedRoom = resolveRoom(room, parent);
      syncRole();
      world.add(id, object, { position, yaw, state, room: assignedRoom, collider, reach });
      try {
        show(id, object, { view, parent, label, prompts, onChange });
      } catch (error) {
        world.unplace(id);
        throw error;
      }
      homes.set(id, { position: pointOf(position ?? [0, 0, 0], { partial: true }), yaw: yaw ?? 0, room: assignedRoom });
      session.refresh?.();
      return () => {
        if (placed.get(id)?.object !== object) return;
        world.unplace(id);
        homes.delete(id);
        hide(id);
      };
    },
    perform,
    // 途中で増やせる物の種類を決める。type は class か、物を作る関数。取り消す関数を返す
    //   view(object): ObjectView を作る関数。parent・label・prompts は place と同じ
    //   onChange(object): 増えたときと、状態か位置が変わったとき。onRemove(object): 取り除かれたとき
    //   canSpawn(player, { position, yaw, state }): spawn() を受け付ける条件。state を渡す場合は必須
    //   canRemove(object, player): remove() を受け付ける条件
    define(type, create, { canSpawn, canRemove, view, parent, room, label, prompts, onChange, onRemove, collider, reach, ...unknown } = {}) {
      checkOptions(`entities.define('${type}')`, unknown);
      const assignedRoom = resolveRoom(room, parent);
      const options = { view, parent, room: assignedRoom, label, prompts, onChange, onRemove };
      syncRole();
      const undefine = world.define(type, create, { canSpawn, canRemove, room: assignedRoom, collider, reach });
      types.set(type, options);
      syncSpawned();
      session.refresh?.();
      return () => {
        if (types.get(type) !== options) return;
        undefine();
        syncSpawned();
        types.delete(type);
      };
    },
    // define した種類の物を、全員の画面に増やす。{ ok, reason?, object? } を返す
    async spawn(type, { position = { x: 0, y: 0, z: 0 }, yaw, state, room, ...unknown } = {}) {
      checkOptions(`entities.spawn('${type}')`, unknown);
      const assignedRoom = room === undefined ? undefined : resolveRoom(room, undefined);
      return request({
        spawn: type, position: pointOf(position, { partial: true }), yaw, state,
        ...(assignedRoom !== undefined && { room: assignedRoom })
      });
    },
    // spawn で増やした物を、全員の画面から取り除く。{ ok, reason? } を返す
    remove: (target) => request({ remove: (typeof target === 'string' ? target : target?.id) ?? '' }),
    // 自分の体の点を追加する。read(): 世界座標か、使わない間は null。
    // 規則では player.point(name) に付けて動かすか、player.at(name) で位置を読む。取り除く関数を返す
    point(name, read) {
      if (name === 'rightHand' || points.has(name)) throw new Error(`体の点の名前が重複しています: ${name}`);
      points.set(name, read);
      return () => points.delete(name);
    },
    get: (id) => world.object(id),
    // 参加者の表示に使う。自分が乗っている物と、その物から見た位置 { id, position, yaw }。乗っていなければ null
    ride: () => rideOf(getPlayer()),
    // 物から見た位置 ride を、表示している物に合わせた世界座標 { position, yaw } にする。物がなければ null
    locate(ride) {
      const view = placed.get(ride?.id)?.view;
      return view ? toWorld(shownPose(view), ride) : null;
    },
    // 自分の参加者 id。持ち主の判定に使う
    get selfId() { return selfId; },
    // 通信路をつなぐ。{ isConnected, isHost, selfId, hostId, members, send(to | null, message) }。
    // 受信した内容は、返り値の receive(from, message) に渡す
    connect(next) {
      if (transport) throw new Error('物の共有には、すでに別の通信路がつながっています');
      transport = next;
      return {
        receive(from, message) {
          syncRole();
          // A Guest accepts authoritative state only from the Host selected by its transport.
          if (session instanceof EntityClient)
            return from === transport.hostId() && session.receive(message);
          return session.receive(from, message);
        },
        dispose() { transport = null; syncRole(); }
      };
    },
    // 全部の物の状態。保存と復元に使う。復元できない内容なら、何も変えずにエラーにする。
    // moved は、置いた位置から動いた物の id。ほかの物は、復元するときの作品の配置に従う
    save: () => ({ ...world.save(), moved: [...homes.keys()].filter((id) => !atHome(id)) }),
    load(saved) {
      if (session instanceof EntityClient) throw new Error('参加中の部屋の状態は、Host だけが復元できます');
      world.check(saved);
      const { players } = world.save();
      const absent = Object.keys(isPlain(saved.players) ? saved.players : {}).filter((id) => !Object.hasOwn(players, id));
      const objects = { ...saved.objects };
      if (Array.isArray(saved.moved)) for (const [id, home] of homes)
        if (Object.hasOwn(objects, id) && !saved.moved.includes(id)) objects[id] = { ...objects[id], ...home };
      world.load({ ...saved, objects, players: { ...Object.fromEntries(absent.map((id) => [id, null])), ...players } });
      // 保存した時にいて今はいない参加者は、退出したものとして扱う（持っていた物は手を離れる）
      for (const id of absent) world.leave(id);
      world.restored();
      world.settle();
      syncSpawned();
      // 復元した位置から表示する。前の位置から動かすと、上に立つ人の足場が一瞬なくなる
      for (const entry of placed.values()) Object.assign(entry, { motion: new Motion(entry.object.position), dirty: true });
      invalidate();
    }
  };
}
