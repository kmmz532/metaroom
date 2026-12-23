// ホログラム表示プラグイン。浮かぶ半透明パネルに文字と選択肢を描き、
// パネル上の選択肢・アクションボタンを直接クリック／タップして選べる。
//
// 使い方は宣言だけ。表示内容は setContent で渡し、選択は生成時の
// onSelect / onAction で受ける。描画や当たり判定を使う側に書かせない。
//   const hologram = createHologram({
//     group, position: [0, 1.6, -3], hooks,
//     onSelect: (index, choice) => { … },
//     onAction: (id) => { … }
//   });
//   hologram.setContent({
//     title: '問題', meta: '1 / 5', body: '…', note: '…',
//     columns: 2,
//     choices: [
//       { label: 'A. …', state: 'correct' },  // correct | mine | disabled
//       { label: 'B. …', state: 'mine' },
//       'C. …',                                // 文字列は通常状態
//       { label: 'D. …', state: 'disabled' }
//     ],
//     actions: [{ id: 'next', label: '次へ' }]
//   });
//
// クリックは input:primary-start フックで受ける。マウス・タッチ・
// ポインターロック中の画面中心が同じ経路になる。DOMへ直接リスナーを
// 張らないので、メニュー表示中などの入力の扱いは既存の仕組みに従う。
// 浮遊アニメーションは frame フックで自動で進む。使う側の update は無い。
// 内容の共有（マルチプレイ）は使う側の責務。setContent を共有状態の
// apply から呼ぶ。
import * as THREE from 'three';

const CHOICE_STATES = new Set(['normal', 'correct', 'mine', 'disabled']);

// 表示内容を正規化し、不正な宣言は理由付きで弾く。描画と当たり判定は
// この形だけを見るので、使う側の書き方の揺れが中に入らない。
export function normalizeHologramContent(next = {}) {
  const merged = {
    title: '', meta: '', body: '', note: '', align: 'left', columns: 1,
    choices: [], actions: [], ...next
  };
  if (!Array.isArray(merged.choices)) throw new Error('hologram: choices must be an array');
  if (!Array.isArray(merged.actions)) throw new Error('hologram: actions must be an array');
  if (!Number.isInteger(merged.columns) || merged.columns < 1)
    throw new Error(`hologram: columns must be a positive integer, got ${merged.columns}`);
  if (!['left', 'center'].includes(merged.align))
    throw new Error(`hologram: align must be "left" or "center", got ${merged.align}`);
  const choices = merged.choices.map((choice, i) => {
    const item = typeof choice === 'string' ? { label: choice } : choice;
    if (!item || typeof item.label !== 'string')
      throw new Error(`hologram: choice ${i} needs a string label`);
    const state = item.state ?? 'normal';
    if (!CHOICE_STATES.has(state))
      throw new Error(`hologram: choice ${i} state must be normal/correct/mine/disabled, got ${state}`);
    return { label: item.label, state, accent: item.accent ?? null };
  });
  const actions = merged.actions.map((action, i) => {
    if (!action || typeof action.id !== 'string' || !action.id)
      throw new Error(`hologram: action ${i} needs a string id`);
    if (typeof action.label !== 'string')
      throw new Error(`hologram: action ${i} needs a string label`);
    return { id: action.id, label: action.label, disabled: action.disabled === true };
  });
  return {
    title: String(merged.title ?? ''), meta: String(merged.meta ?? ''),
    body: String(merged.body ?? ''), note: String(merged.note ?? ''),
    align: merged.align, columns: merged.columns, choices, actions
  };
}

// 選択肢とアクションボタンの矩形（UV座標、v は上から）。描画と
// 当たり判定で同じ配置を使う。
export function hologramLayout(choiceCount, actionCount = 0, columns = 1) {
  for (const [name, value] of [['choices', choiceCount], ['actions', actionCount]])
    if (!Number.isInteger(value) || value < 0)
      throw new Error(`hologram: ${name} count must be a non-negative integer, got ${value}`);
  if (!Number.isInteger(columns) || columns < 1)
    throw new Error(`hologram: columns must be a positive integer, got ${columns}`);
  const gap = 0.02;
  const choicesTop = 0.42;
  const choicesBottom = actionCount ? 0.855 : 0.96;
  const rows = Math.ceil(choiceCount / columns);
  const cellWidth = (0.88 - gap * (columns - 1)) / columns;
  const cellHeight = rows
    ? Math.min(0.16, (choicesBottom - choicesTop - gap * (rows - 1)) / rows) : 0;
  const choices = [];
  for (let i = 0; i < choiceCount; i++)
    choices.push({
      x: 0.06 + (i % columns) * (cellWidth + gap),
      y: choicesTop + Math.floor(i / columns) * (cellHeight + gap),
      width: cellWidth, height: cellHeight
    });
  const actions = [];
  if (actionCount) {
    const actionWidth = Math.min(0.44, (0.88 - gap * (actionCount - 1)) / actionCount);
    const total = actionWidth * actionCount + gap * (actionCount - 1);
    for (let i = 0; i < actionCount; i++)
      actions.push({
        x: 0.5 - total / 2 + i * (actionWidth + gap), y: 0.88,
        width: actionWidth, height: 0.08
      });
  }
  return { choices, actions };
}

// 互換用の薄い別名。配置の実体は hologramLayout だけ。
export function choiceRects(count) {
  return hologramLayout(count).choices;
}

// UV（u: 左→右、v: 上→下）から矩形の番号を返す。外れたら -1。
export function hitRect(rects, u, v) {
  return rects.findIndex((r) => u >= r.x && u <= r.x + r.width && v >= r.y && v <= r.y + r.height);
}
export const hitChoice = hitRect;

const toVector3 = (position) => {
  const v = Array.isArray(position)
    ? new THREE.Vector3(position[0], position[1], position[2])
    : position?.clone?.();
  if (!v || ![v.x, v.y, v.z].every(Number.isFinite))
    throw new Error('hologram: position must be [x, y, z] or a Vector3 with finite values');
  return v;
};

export function createHologram({
  group,
  position = [0, 1.6, 0],
  rotationY = 0,
  width = 2.4,
  height = 1.5,
  hooks = null,
  camera = null,
  reach = 4.5,
  canClick = () => true,
  accent = '#39d5ff',
  onSelect = null,
  onAction = null
} = {}) {
  if (!group?.add) throw new Error('hologram: group is required');
  if (!(width > 0) || !(height > 0))
    throw new Error(`hologram: width and height must be positive, got ${width} x ${height}`);
  if (!(reach > 0)) throw new Error(`hologram: reach must be positive, got ${reach}`);
  for (const [name, fn] of [['onSelect', onSelect], ['onAction', onAction], ['canClick', canClick]])
    if (fn !== null && typeof fn !== 'function')
      throw new Error(`hologram: ${name} must be a function`);
  const origin = toVector3(position);

  const root = new THREE.Group();
  root.position.copy(origin);
  root.rotation.y = rotationY;
  group.add(root);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.round((1024 * height) / width);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  root.add(panel);
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 0.12, height + 0.12),
    new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  glow.position.z = -0.02;
  root.add(glow);
  // 投影台座。浮いている表示だと分かるように、パネルの下に置く。
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.45, 0.18, 24),
    new THREE.MeshStandardMaterial({ color: 0x22384a, roughness: 0.5, metalness: 0.4 })
  );
  base.position.y = -height / 2 - 0.55;
  root.add(base);
  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(width * 0.42, 0.55, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  beam.position.y = -height / 2 - 0.28;
  root.add(beam);

  let content = normalizeHologramContent();
  let currentCamera = camera;
  let disposed = false;
  let elapsed = 0;
  const offs = [];

  // パネルの表側（+Z側）から見ているときだけ選べる。裏側は文字が
  // 鏡像で読めないので、クリックを受け付けない。
  const facingCamera = (cam) => {
    if (!cam) return false;
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
    const toCamera = cam.getWorldPosition(new THREE.Vector3()).sub(root.getWorldPosition(new THREE.Vector3()));
    return normal.dot(toCamera) > 0;
  };

  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const layout = () => hologramLayout(content.choices.length, content.actions.length, content.columns);
  // NDC（-1..1）から当たったものを返す。外れたら null。
  // テストや VR 入力からも使える。disabled は当たらない。
  const pick = (ndc, cam = currentCamera) => {
    if (!cam || !facingCamera(cam)) return null;
    ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), cam);
    const hit = ray.intersectObject(panel, false)[0];
    if (!hit?.uv || hit.distance > reach) return null;
    const u = hit.uv.x;
    const v = 1 - hit.uv.y;
    const rects = layout();
    const actionIndex = hitRect(rects.actions, u, v);
    if (actionIndex >= 0)
      return content.actions[actionIndex].disabled
        ? null : { kind: 'action', index: actionIndex, action: content.actions[actionIndex] };
    const index = hitRect(rects.choices, u, v);
    if (index < 0 || content.choices[index].state === 'disabled') return null;
    return { kind: 'choice', index, choice: content.choices[index] };
  };

  const wrap = (text, maxWidth, font) => {
    ctx.font = font;
    const lines = [];
    for (const paragraph of String(text).split('\n')) {
      let line = '';
      for (const ch of paragraph) {
        if ((ctx.measureText?.(line + ch)?.width ?? (line.length + 1) * 24) > maxWidth && line) {
          lines.push(line);
          line = ch;
        } else line += ch;
      }
      lines.push(line);
    }
    return lines;
  };

  const STATE_FILL = {
    normal: 'rgba(57, 213, 255, 0.16)',
    correct: 'rgba(46, 160, 90, 0.9)',
    mine: 'rgba(190, 140, 40, 0.9)',
    disabled: 'rgba(70, 90, 105, 0.55)'
  };

  const drawContent = () => {
    const w = canvas.width;
    const h = canvas.height;
    const center = content.align === 'center';
    const textX = center ? w / 2 : w * 0.06;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8, 32, 48, 0.82)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 6, w - 12, h - 12, 28);
    ctx.fill();
    ctx.stroke();
    ctx.textBaseline = 'top';
    ctx.textAlign = center ? 'center' : 'left';
    let y = h * 0.04;
    ctx.fillStyle = '#eaf9ff';
    for (const line of wrap(content.title, w * 0.88, `bold ${Math.round(h * 0.07)}px sans-serif`)) {
      if (!line) continue;
      ctx.font = `bold ${Math.round(h * 0.07)}px sans-serif`;
      ctx.fillText(line, textX, y);
      y += h * 0.085;
    }
    if (content.meta) {
      ctx.fillStyle = accent;
      ctx.font = `${Math.round(h * 0.04)}px sans-serif`;
      ctx.fillText(content.meta, textX, y, w * 0.88);
      y += h * 0.055;
    }
    ctx.fillStyle = '#ffffff';
    for (const line of wrap(content.body, w * 0.88, `bold ${Math.round(h * 0.055)}px sans-serif`)) {
      if (!line || y > h * (content.choices.length ? 0.34 : 0.82)) break;
      ctx.font = `bold ${Math.round(h * 0.055)}px sans-serif`;
      ctx.fillText(line, textX, y);
      y += h * 0.068;
    }
    if (content.note) {
      ctx.fillStyle = '#bfe9ff';
      ctx.font = `${Math.round(h * 0.038)}px sans-serif`;
      ctx.fillText(content.note, textX, h * 0.365, w * 0.88);
    }
    const rects = layout();
    const drawButton = (r, label, fill, stroke, dim, fontScale = 0.42) => {
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(r.x * w, r.y * h, r.width * w, r.height * h, 16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = dim ? 'rgba(255, 255, 255, 0.55)' : '#ffffff';
      ctx.font = `bold ${Math.round(r.height * h * fontScale)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, (r.x + r.width / 2) * w, (r.y + r.height / 2) * h, r.width * w * 0.94);
      ctx.textBaseline = 'top';
    };
    content.choices.forEach((choice, i) => {
      drawButton(rects.choices[i], choice.label, STATE_FILL[choice.state],
        choice.accent ?? accent, choice.state === 'disabled');
    });
    content.actions.forEach((action, i) => {
      drawButton(rects.actions[i], action.label,
        action.disabled ? STATE_FILL.disabled : 'rgba(20, 110, 110, 0.9)',
        accent, action.disabled, 0.55);
    });
    texture.needsUpdate = true;
  };

  const update = (dt) => {
    elapsed += dt;
    root.position.y = origin.y + Math.sin(elapsed * 1.4) * 0.045;
    root.rotation.y = rotationY + Math.sin(elapsed * 0.5) * 0.03;
    glow.material.opacity = 0.13 + Math.sin(elapsed * 2.2) * 0.04;
  };

  const api = {
    root,
    panel,
    pick,
    setContent(next = {}) {
      content = normalizeHologramContent(next);
      drawContent();
    },
    getContent: () => structuredClone(content),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const off of offs.splice(0)) off?.();
      group.remove(root);
      root.traverse((obj) => {
        obj.geometry?.dispose?.();
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const material of materials) {
          material?.map?.dispose?.();
          material?.dispose?.();
        }
      });
    }
  };

  if (hooks?.on) {
    // 浮遊アニメーションとカメラ取得はプラグイン側で進める。
    // 使う側が毎フレーム update を呼ぶ形にしない（忘れると静かに止まる）。
    const off = hooks.on('frame', (dt, frameCamera) => {
      if (frameCamera) currentCamera = frameCamera;
      if (!disposed && group.visible) update(dt);
    });
    if (typeof off === 'function') offs.push(off);
  }
  if (hooks?.filter) {
    const off = hooks.filter('input:primary-start', (handled, event) => {
      if (handled || disposed || !currentCamera || !group.visible || !canClick()) return handled;
      if (!facingCamera(currentCamera)) return handled;
      if (typeof document !== 'undefined' && document.pointerLockElement) pointer.set(0, 0);
      else {
        const rect = event?.target?.getBoundingClientRect?.();
        if (!rect?.width || !rect?.height) return handled;
        pointer.set(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          1 - ((event.clientY - rect.top) / rect.height) * 2
        );
      }
      const hit = pick(pointer, currentCamera);
      if (!hit) return handled;
      if (hit.kind === 'action') onAction?.(hit.action.id, hit.action, hit.index);
      else onSelect?.(hit.index, hit.choice);
      return true;
    });
    if (typeof off === 'function') offs.push(off);
  }
  drawContent();
  return api;
}

export default function hologram(options = {}) {
  const { id = 'hologram', ...rest } = options;
  return {
    id,
    setup(context) {
      const api = createHologram({ hooks: context.hooks, camera: context.camera ?? null, ...rest });
      context.onDispose?.(() => api.dispose());
      return api;
    }
  };
}
