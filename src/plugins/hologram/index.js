// ホログラム表示プラグイン。浮かぶ半透明パネルに汎用要素を描き、
// パネル上のボタンを直接クリック／タップできる。選択肢のような
// 特定用途の概念は持たない。クイズの選択肢も、使う側が button 要素を
// 並べて作る。
//
// 使い方は宣言だけ。表示内容は setContent({ elements }) で渡し、
// ボタンは各自 onClick を持つ。id 文字列を解釈して振り分ける形には
// しない（id は識別が要るときだけ付ける任意の名前）。
//   const hologram = createHologram({ group, position: [0, 1.6, -3], hooks });
//   hologram.setContent({ elements: [
//     { type: 'text', text: '問題', size: 'title', align: 'center' },
//     { type: 'text', text: '…', size: 'body' },
//     { type: 'row', children: [
//       { type: 'button', label: 'A. …', onClick: () => choose(0) },
//       { type: 'button', label: 'B. …', tone: 'success', onClick: () => choose(1) }
//     ]},
//     { type: 'spacer' },
//     { type: 'button', label: '次へ', onClick: () => next() }
//   ]});
//
// 要素は text / button / row / spacer / divider。row の中は text と
// button と spacer（flex で幅の比率を指定）。button は tone
// （normal / success / warning / muted）と accent（枠色）、disabled を
// 持てる。height はパネル高さに対する割合で、省略時は要素ごとの既定。
//
// カスタマイズは呼び出し側が持つ:
// - 配置: setContent({ elements, padding, gap })、要素の width /
//   alignSelf（left/center/right）、row の gap / flex
// - 色・状態: button の tone / disabled に加え style: { fill, stroke,
//   color } で個別上書き。text は color
// - サイズ・文字: height / flex、text の size / weight / fontScale、
//   button の style.fontScale
// - カスタム描画: 要素に draw(ctx, rect, element) を渡すと、その要素の
//   描画だけを差し替える（rect はピクセル座標）。当たり判定は通常通り。
//
// クリックは input:primary-start フックで受ける。マウス・タッチ・
// ポインターロック中の画面中心が同じ経路になる。DOMへ直接リスナーを
// 張らないので、メニュー表示中などの入力の扱いは既存の仕組みに従う。
// 浮遊アニメーションは frame フックで自動で進む。使う側の update は無い。
// 内容の共有（マルチプレイ）は使う側の責務。setContent を共有状態の
// apply から呼ぶ。
import * as THREE from 'three';

const ELEMENT_TYPES = new Set(['text', 'button', 'row', 'spacer', 'divider']);
const TEXT_SIZES = new Set(['title', 'body', 'small']);
const BUTTON_TONES = new Set(['normal', 'success', 'warning', 'muted']);
const TEXT_HEIGHT = { title: 0.085, body: 0.068, small: 0.05 };

function normalizeElement(element, path, ids) {
  if (!element || typeof element !== 'object' || !ELEMENT_TYPES.has(element.type))
    throw new Error(`hologram: element ${path} type must be text/button/row/spacer/divider, got ${element?.type}`);
  const out = { type: element.type };
  if (element.height !== undefined) {
    if (!(element.height > 0) || element.height > 1)
      throw new Error(`hologram: element ${path} height must be in (0, 1], got ${element.height}`);
    out.height = element.height;
  }
  if (element.flex !== undefined) {
    if (!(element.flex > 0))
      throw new Error(`hologram: element ${path} flex must be positive, got ${element.flex}`);
    out.flex = element.flex;
  }
  if (element.width !== undefined) {
    if (!(element.width > 0) || element.width > 1)
      throw new Error(`hologram: element ${path} width must be in (0, 1], got ${element.width}`);
    out.width = element.width;
  }
  if (element.alignSelf !== undefined) {
    if (!['left', 'center', 'right'].includes(element.alignSelf))
      throw new Error(`hologram: element ${path} alignSelf must be left/center/right, got ${element.alignSelf}`);
    out.alignSelf = element.alignSelf;
  }
  if (element.style !== undefined) {
    if (!element.style || typeof element.style !== 'object' || Array.isArray(element.style))
      throw new Error(`hologram: element ${path} style must be an object`);
    const style = {};
    for (const key of ['fill', 'stroke', 'color'])
      if (element.style[key] !== undefined) style[key] = String(element.style[key]);
    if (element.style.fontScale !== undefined) {
      if (!(element.style.fontScale > 0))
        throw new Error(`hologram: element ${path} style.fontScale must be positive`);
      style.fontScale = element.style.fontScale;
    }
    if (element.style.radius !== undefined) {
      if (!(element.style.radius >= 0))
        throw new Error(`hologram: element ${path} style.radius must be non-negative`);
      style.radius = element.style.radius;
    }
    out.style = style;
  }
  if (element.draw !== undefined) {
    if (typeof element.draw !== 'function')
      throw new Error(`hologram: element ${path} draw must be a function`);
    out.draw = element.draw;
  }
  if (out.type === 'text') {
    if (typeof element.text !== 'string')
      throw new Error(`hologram: text element ${path} needs a string text`);
    const size = element.size ?? 'body';
    if (!TEXT_SIZES.has(size))
      throw new Error(`hologram: text element ${path} size must be title/body/small, got ${size}`);
    const align = element.align ?? 'left';
    if (!['left', 'center', 'right'].includes(align))
      throw new Error(`hologram: text element ${path} align must be left/center/right, got ${align}`);
    const weight = element.weight ?? (size === 'small' ? 'normal' : 'bold');
    if (!['normal', 'bold'].includes(weight))
      throw new Error(`hologram: text element ${path} weight must be normal/bold, got ${weight}`);
    Object.assign(out, { text: element.text, size, align, weight, color: element.color ?? null });
  } else if (out.type === 'button') {
    // id は任意（識別が要るときだけ）。付けるなら文字列で重複なし。
    if (element.id !== undefined && element.id !== null) {
      if (typeof element.id !== 'string' || !element.id)
        throw new Error(`hologram: button element ${path} id must be a non-empty string`);
      if (ids.has(element.id))
        throw new Error(`hologram: button id ${element.id} is duplicated`);
      ids.add(element.id);
    }
    // 押しても何も起きないボタンを作れないよう onClick は必須。
    if (typeof element.onClick !== 'function')
      throw new Error(`hologram: button element ${path} needs an onClick function`);
    if (typeof element.label !== 'string')
      throw new Error(`hologram: button element ${path} needs a string label`);
    const tone = element.tone ?? 'normal';
    if (!BUTTON_TONES.has(tone))
      throw new Error(`hologram: button element ${path} tone must be normal/success/warning/muted, got ${tone}`);
    Object.assign(out, {
      id: element.id ?? null, label: element.label, tone, onClick: element.onClick,
      accent: element.accent ?? null, disabled: element.disabled === true
    });
  } else if (out.type === 'row') {
    if (!Array.isArray(element.children) || !element.children.length)
      throw new Error(`hologram: row element ${path} needs non-empty children`);
    const gap = element.gap ?? 0.02;
    if (!(gap >= 0) || gap > 0.2)
      throw new Error(`hologram: row element ${path} gap must be in [0, 0.2], got ${gap}`);
    out.gap = gap;
    out.children = element.children.map((child, i) => {
      if (child?.type === 'row' || child?.type === 'divider')
        throw new Error(`hologram: row element ${path} cannot contain ${child.type}`);
      return normalizeElement(child, `${path}.${i}`, ids);
    });
  } else if (out.type === 'divider') {
    out.color = element.color ?? null;
  }
  return out;
}

// 表示内容を正規化し、不正な宣言は理由付きで弾く。描画と当たり判定は
// この形だけを見るので、使う側の書き方の揺れが中に入らない。
export function normalizeHologramContent(next = {}) {
  if (!next || typeof next !== 'object' || Array.isArray(next))
    throw new Error('hologram: content must be an object with elements');
  for (const key of Object.keys(next))
    if (!['elements', 'padding', 'gap'].includes(key))
      throw new Error(`hologram: unknown content key ${key}, use elements`);
  const elements = next.elements ?? [];
  if (!Array.isArray(elements)) throw new Error('hologram: elements must be an array');
  const padding = next.padding ?? 0.06;
  if (!(padding >= 0) || padding >= 0.5)
    throw new Error(`hologram: padding must be in [0, 0.5), got ${padding}`);
  const gap = next.gap ?? 0.015;
  if (!(gap >= 0) || gap > 0.2)
    throw new Error(`hologram: gap must be in [0, 0.2], got ${gap}`);
  const ids = new Set();
  return { elements: elements.map((el, i) => normalizeElement(el, String(i), ids)), padding, gap };
}

function naturalHeight(element) {
  if (element.height) return element.height;
  if (element.type === 'text')
    return TEXT_HEIGHT[element.size] * Math.max(1, element.text.split('\n').length);
  if (element.type === 'button') return 0.12;
  if (element.type === 'row') return Math.max(...element.children.map(naturalHeight));
  return 0.02; // spacer / divider
}

// 要素の矩形（UV座標、v は上から）を平らな一覧で返す。描画と当たり
// 判定で同じ配置を使う。入りきらない場合は全体を比例縮小する。
export function hologramLayout(content) {
  const normalizedContent = normalizeHologramContent(
    Array.isArray(content) ? { elements: content } : content);
  const normalized = normalizedContent.elements;
  const gap = normalizedContent.gap;
  const padding = normalizedContent.padding;
  const top = 0.04;
  const available = 0.92;
  const heights = normalized.map(naturalHeight);
  const total = heights.reduce((a, b) => a + b, 0) + gap * Math.max(0, normalized.length - 1);
  const scale = total > available ? available / total : 1;
  const entries = [];
  let y = top;
  normalized.forEach((element, i) => {
    const height = heights[i] * scale;
    if (element.type === 'row') {
      const flexTotal = element.children.reduce((a, c) => a + (c.flex ?? 1), 0);
      const inner = (1 - padding * 2) - element.gap * (element.children.length - 1);
      let x = padding;
      for (const child of element.children) {
        const width = inner * ((child.flex ?? 1) / flexTotal);
        entries.push({ element: child, rect: { x, y, width, height } });
        x += width + element.gap;
      }
    } else {
      const full = 1 - padding * 2;
      const width = element.width ? Math.min(full, element.width) : full;
      const x = element.alignSelf === 'center' ? padding + (full - width) / 2
        : element.alignSelf === 'right' ? padding + full - width : padding;
      entries.push({ element, rect: { x, y, width, height } });
    }
    y += height + gap * scale;
  });
  return entries;
}

// UV（u: 左→右、v: 上→下）から矩形の番号を返す。外れたら -1。
export function hitRect(rects, u, v) {
  return rects.findIndex((r) => u >= r.x && u <= r.x + r.width && v >= r.y && v <= r.y + r.height);
}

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
  onElement = null
} = {}) {
  if (!group?.add) throw new Error('hologram: group is required');
  if (!(width > 0) || !(height > 0))
    throw new Error(`hologram: width and height must be positive, got ${width} x ${height}`);
  if (!(reach > 0)) throw new Error(`hologram: reach must be positive, got ${reach}`);
  if (onElement !== null)
    throw new Error('hologram: onElement is removed; put onClick on each button element');
  if (typeof canClick !== 'function')
    throw new Error('hologram: canClick must be a function');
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
  const layout = () => hologramLayout(content);
  // NDC（-1..1）から当たったものを返す。外れたら null。
  // テストや VR 入力からも使える。disabled は当たらない。
  const pick = (ndc, cam = currentCamera) => {
    if (!cam || !facingCamera(cam)) return null;
    ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), cam);
    const hit = ray.intersectObject(panel, false)[0];
    if (!hit?.uv || hit.distance > reach) return null;
    const u = hit.uv.x;
    const v = 1 - hit.uv.y;
    const entries = layout();
    for (let i = entries.length - 1; i >= 0; i--) {
      const { element, rect } = entries[i];
      if (element.type !== 'button' || element.disabled) continue;
      if (u >= rect.x && u <= rect.x + rect.width && v >= rect.y && v <= rect.y + rect.height)
        return { element, rect };
    }
    return null;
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

  const TONE_FILL = {
    normal: 'rgba(57, 213, 255, 0.16)',
    success: 'rgba(46, 160, 90, 0.9)',
    warning: 'rgba(190, 140, 40, 0.9)',
    muted: 'rgba(70, 90, 105, 0.55)'
  };
  const TEXT_FONT = { title: 0.07, body: 0.055, small: 0.038 };

  const drawContent = () => {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8, 32, 48, 0.82)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 6, w - 12, h - 12, 28);
    ctx.fill();
    ctx.stroke();
    for (const { element, rect } of layout()) {
      const x = rect.x * w;
      const y = rect.y * h;
      const rw = rect.width * w;
      const rh = rect.height * h;
      if (element.draw) {
        ctx.save();
        element.draw(ctx, { x, y, width: rw, height: rh }, element);
        ctx.restore();
        continue;
      }
      if (element.type === 'text') {
        const fontPx = Math.round(h * TEXT_FONT[element.size] * (element.style?.fontScale ?? 1));
        ctx.fillStyle = element.style?.color ?? element.color ?? (element.size === 'small' ? '#bfe9ff' : '#ffffff');
        ctx.textAlign = element.align;
        ctx.textBaseline = 'top';
        const textX = element.align === 'center' ? x + rw / 2
          : element.align === 'right' ? x + rw : x;
        let lineY = y;
        const font = `${element.weight === 'bold' ? 'bold ' : ''}${fontPx}px sans-serif`;
        for (const line of wrap(element.text, rw, font)) {
          if (lineY + fontPx > y + rh + fontPx * 0.4) break;
          ctx.font = font;
          ctx.fillText(line, textX, lineY, rw);
          lineY += fontPx * 1.24;
        }
      } else if (element.type === 'button') {
        ctx.fillStyle = element.style?.fill
          ?? (element.disabled && element.tone === 'normal' ? TONE_FILL.muted : TONE_FILL[element.tone]);
        ctx.strokeStyle = element.style?.stroke ?? element.accent ?? accent;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(x, y, rw, rh, element.style?.radius ?? 16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = element.style?.color ?? (element.disabled ? 'rgba(255, 255, 255, 0.55)' : '#ffffff');
        ctx.font = `bold ${Math.round(rh * 0.42 * (element.style?.fontScale ?? 1))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(element.label, x + rw / 2, y + rh / 2, rw * 0.94);
        ctx.textBaseline = 'top';
      } else if (element.type === 'divider') {
        ctx.strokeStyle = element.color ?? accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, y + rh / 2);
        ctx.lineTo(x + rw, y + rh / 2);
        ctx.stroke();
      }
    }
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
    getContent: () => JSON.parse(JSON.stringify(content, (k, v) => (typeof v === 'function' ? undefined : v))),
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
      hit.element.onClick();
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
