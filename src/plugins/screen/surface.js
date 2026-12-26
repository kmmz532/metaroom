// スクリーン共通土台。空中でも物体表面でも使える表示面に、汎用要素を
// 貼り付けて描き、ボタン要素を直接クリック／タップできる。
// ホログラムはこの派生（浮遊・半透明・発光・投影台座）で、
// src/plugins/hologram が既定値だけを変えて提供する。
//
// 使い方は宣言だけ。1枚に動画だけ・文字だけ・両方・区画分けもできる:
//   const screen = createScreen({ group, position: [0, 1.6, -3], hooks, opacity: 0.9 });
//   screen.setContent({ elements: [
//     { type: 'text', text: '題', size: 'title', align: 'center' },
//     { type: 'row', children: [
//       { type: 'video', source: videoElementOrUrl, height: 0.4 },
//       { type: 'column', children: [
//         { type: 'button', label: 'A. …', onClick: () => choose(0) },
//         { type: 'html', url: 'https://example.com/', height: 0.3 }
//       ]}
//     ]}
//   ]});
//
// 要素は text / button / row / column / spacer / divider / video / html。
// video は video要素・MediaStream・URL文字列を canvas へ描く（fit: cover/contain）。
// html は DOM要素・HTML文字列・URL（iframe）を要素の矩形へ射影して重ねる
// 入口で、既存 screen の showElement/showUrl と同じ考え方を区画単位にしたもの。
// safety は既定 true: iframe は sandbox（スクリプト実行なし）で開き、
// DOM要素は複製して script・イベント属性・javascript: URL等を取り除く。
// その分スクリプトが要るページや生きたDOM要素は動かない。自由度が要る
// ときだけ safety: false で対策を外す（信頼できる内容だけに使うこと）。
// 名前は safety: sandbox は iframe の仕組み名でDOM側の対策まで指せず、
// safe は形容詞で何が起きるか曖昧、trusted は内容への信頼を表し
// true で対策が外れる向きが逆になるため。
// 選択肢のような特定用途の概念は持たない。ボタンは各自 onClick を持ち、
// id 文字列を解釈して振り分ける形にはしない。
//
// 見た目は生成オプションで決める: opacity（透過率）、background、accent、
// sides（both: どちらからも読める / front: 表だけ / double: 裏は鏡像）、
// floating（上下の浮遊。ホログラムの性質で on/off 可。動きを減らす設定が
// 有効なときは floating 指定でも止まる）/ glow / pedestal。
// 描画は内容が変わったときだけ。video は canvas へ描かず VideoTexture の
// 別メッシュで貼るので、再生中も canvas の再描画は起きない。
// クリックは input:primary-start フック、浮遊と動画・html射影は frame
// フックで自動で進む。使う側の update は無い。内容の共有は使う側の責務。
import * as THREE from 'three';
import { reducedMotion } from '../../reduced-motion.js';
import { createSkinnedOccluder, isSkinnedOccluder } from './skinned-occluder.js';

const BODY_HEIGHT = 1.6; // 届く距離を測るときの、アバターの高さ（m）
const ELEMENT_TYPES = new Set(['text', 'button', 'row', 'column', 'spacer', 'divider', 'video', 'html']);
const TEXT_SIZES = new Set(['title', 'body', 'small']);
const BUTTON_TONES = new Set(['normal', 'success', 'warning', 'muted']);
const TEXT_HEIGHT = { title: 0.085, body: 0.068, small: 0.05 };
const TEXT_FONT = { title: 0.07, body: 0.055, small: 0.038 };
const BUTTON_FONT = 0.05;
const COMMON_KEYS = ['type', 'height', 'flex', 'width', 'alignSelf', 'style', 'draw'];
const ELEMENT_KEYS = {
  text: [...COMMON_KEYS, 'text', 'size', 'align', 'weight', 'color'],
  button: [...COMMON_KEYS, 'id', 'label', 'tone', 'accent', 'disabled', 'onClick'],
  row: [...COMMON_KEYS, 'children', 'gap'],
  column: [...COMMON_KEYS, 'children', 'gap'],
  spacer: COMMON_KEYS,
  divider: [...COMMON_KEYS, 'color'],
  video: [...COMMON_KEYS, 'source', 'label', 'fit', 'onClick', 'disabled'],
  html: [...COMMON_KEYS, 'element', 'html', 'url', 'safety', 'label', 'interactive', 'onClick', 'disabled']
};
const STYLE_KEYS = ['fill', 'stroke', 'color', 'fontScale', 'radius'];
const OPTION_KEYS = ['group', 'position', 'rotationY', 'width', 'height', 'hooks',
  'camera', 'reach', 'canClick', 'accent', 'sides', 'opacity', 'background',
  'floating', 'glow', 'pedestal', 'includeTransparentOccluders', 'occlusionRoots', 'onElement'];

export function isHtmlOcclusionBlocker(materials, includeTransparentOccluders = false) {
  return includeTransparentOccluders || !(
    materials.length && materials.every((material) => material?.transparent && (material.opacity ?? 1) < 0.95)
  );
}
export function collectHtmlOcclusionBlockers(roots, excludedRoot, includeTransparentOccluders = false) {
  const blockers = [];
  const seen = new Set();
  for (const sceneRoot of roots) {
    sceneRoot?.traverse?.((object) => {
      if (!object.isMesh || !object.visible || seen.has(object)) return;
      for (let node = object; node; node = node.parent) {
        if (node === excludedRoot || node.visible === false) return;
      }
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      if (!isHtmlOcclusionBlocker(materials, includeTransparentOccluders)) return;
      seen.add(object);
      blockers.push(object);
    });
  }
  return blockers;
}

// 室内から壁の裏面へ向かうレイも遮蔽として扱う。
// Three.js の通常の Raycaster は FrontSide マテリアルの裏面を拾わないため、
// 遮蔽判定中だけ DoubleSide にし、描画用マテリアルの設定は必ず元へ戻す。
export function withHtmlOcclusionMaterialsDoubleSided(blockers, callback) {
  const originalSides = new Map();
  for (const object of blockers) {
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material || originalSides.has(material) || !('side' in material)) continue;
      originalSides.set(material, material.side);
      material.side = THREE.DoubleSide;
    }
  }
  try {
    return callback();
  } finally {
    for (const [material, side] of originalSides) material.side = side;
  }
}

function rejectUnknownKeys(object, allowed, what) {
  for (const key of Object.keys(object))
    if (!allowed.includes(key))
      throw new Error(`screen: unknown ${what} key ${key}, allowed: ${allowed.join('/')}`);
}

// safety: true でDOM要素を複製して危険な部分を取り除く。元の要素は触らない。
// script・埋め込み・フォーム送信・イベント属性・実行系URLを落とし、
// 入れ子の iframe には sandbox を強制する。複製なので、元の要素の
// その後の変更やイベントリスナーは反映されない（それが要るなら safety: false）。
const UNSAFE_TAGS = new Set(['script', 'object', 'embed', 'base', 'form', 'meta', 'link', 'title']);
export function sanitizeHtmlNode(node) {
  const clone = node.cloneNode ? node.cloneNode(true) : node;
  const walk = (current) => {
    for (const child of [...(current.children ?? [])]) {
      if (UNSAFE_TAGS.has(String(child.tagName ?? '').toLowerCase())) { child.remove?.(); continue; }
      walk(child);
    }
    for (const attr of [...(current.attributes ?? [])]) {
      const name = String(attr.name).toLowerCase();
      const value = String(attr.value ?? '').trim().toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc' ||
          (['href', 'src', 'action', 'xlink:href'].includes(name) &&
            /^(javascript|vbscript|data\s*:\s*text\/html)/.test(value)))
        current.removeAttribute?.(attr.name);
    }
    if (String(current.tagName ?? '').toLowerCase() === 'iframe')
      current.setAttribute?.('sandbox', '');
  };
  if (UNSAFE_TAGS.has(String(clone.tagName ?? '').toLowerCase())) {
    const empty = document.createElement('div');
    return empty;
  }
  walk(clone);
  return clone;
}

function normalizeElement(element, path, ids) {
  if (!element || typeof element !== 'object' || Array.isArray(element) || !ELEMENT_TYPES.has(element.type))
    throw new Error(`screen: element ${path} type must be text/button/row/column/spacer/divider/video/html, got ${element?.type}`);
  rejectUnknownKeys(element, ELEMENT_KEYS[element.type], `element ${path} (${element.type})`);
  const out = { type: element.type };
  if (element.height !== undefined) {
    if (!(element.height > 0) || element.height > 1)
      throw new Error(`screen: element ${path} height must be in (0, 1], got ${element.height}`);
    out.height = element.height;
  }
  if (element.flex !== undefined) {
    if (!(element.flex > 0))
      throw new Error(`screen: element ${path} flex must be positive, got ${element.flex}`);
    out.flex = element.flex;
  }
  if (element.width !== undefined) {
    if (!(element.width > 0) || element.width > 1)
      throw new Error(`screen: element ${path} width must be in (0, 1], got ${element.width}`);
    out.width = element.width;
  }
  if (element.alignSelf !== undefined) {
    if (!['left', 'center', 'right'].includes(element.alignSelf))
      throw new Error(`screen: element ${path} alignSelf must be left/center/right, got ${element.alignSelf}`);
    out.alignSelf = element.alignSelf;
  }
  if (element.style !== undefined) {
    if (!element.style || typeof element.style !== 'object' || Array.isArray(element.style))
      throw new Error(`screen: element ${path} style must be an object`);
    rejectUnknownKeys(element.style, STYLE_KEYS, `element ${path} style`);
    const style = {};
    for (const key of ['fill', 'stroke', 'color'])
      if (element.style[key] !== undefined) style[key] = String(element.style[key]);
    if (element.style.fontScale !== undefined) {
      if (!(element.style.fontScale > 0))
        throw new Error(`screen: element ${path} style.fontScale must be positive`);
      style.fontScale = element.style.fontScale;
    }
    if (element.style.radius !== undefined) {
      if (!(element.style.radius >= 0))
        throw new Error(`screen: element ${path} style.radius must be non-negative`);
      style.radius = element.style.radius;
    }
    out.style = style;
  }
  if (element.draw !== undefined) {
    if (typeof element.draw !== 'function')
      throw new Error(`screen: element ${path} draw must be a function`);
    out.draw = element.draw;
  }
  if (out.type === 'text') {
    if (typeof element.text !== 'string')
      throw new Error(`screen: text element ${path} needs a string text`);
    const size = element.size ?? 'body';
    if (!TEXT_SIZES.has(size))
      throw new Error(`screen: text element ${path} size must be title/body/small, got ${size}`);
    const align = element.align ?? 'left';
    if (!['left', 'center', 'right'].includes(align))
      throw new Error(`screen: text element ${path} align must be left/center/right, got ${align}`);
    const weight = element.weight ?? (size === 'small' ? 'normal' : 'bold');
    if (!['normal', 'bold'].includes(weight))
      throw new Error(`screen: text element ${path} weight must be normal/bold, got ${weight}`);
    Object.assign(out, { text: element.text, size, align, weight, color: element.color ?? null });
  } else if (out.type === 'button') {
    // id は任意（識別が要るときだけ）。付けるなら文字列で重複なし。
    if (element.id !== undefined && element.id !== null) {
      if (typeof element.id !== 'string' || !element.id)
        throw new Error(`screen: button element ${path} id must be a non-empty string`);
      if (ids.has(element.id))
        throw new Error(`screen: button id ${element.id} is duplicated`);
      ids.add(element.id);
    }
    // 押しても何も起きないボタンを作れないよう onClick は必須。
    if (typeof element.onClick !== 'function')
      throw new Error(`screen: button element ${path} needs an onClick function`);
    if (typeof element.label !== 'string')
      throw new Error(`screen: button element ${path} needs a string label`);
    const tone = element.tone ?? 'normal';
    if (!BUTTON_TONES.has(tone))
      throw new Error(`screen: button element ${path} tone must be normal/success/warning/muted, got ${tone}`);
    Object.assign(out, {
      id: element.id ?? null, label: element.label, tone, onClick: element.onClick,
      accent: element.accent ?? null, disabled: element.disabled === true
    });
  } else if (out.type === 'row' || out.type === 'column') {
    if (!Array.isArray(element.children) || !element.children.length)
      throw new Error(`screen: ${out.type} element ${path} needs non-empty children`);
    const gap = element.gap ?? (out.type === 'row' ? 0.02 : 0.015);
    if (!(gap >= 0) || gap > 0.2)
      throw new Error(`screen: ${out.type} element ${path} gap must be in [0, 0.2], got ${gap}`);
    out.gap = gap;
    out.children = element.children.map((child, i) =>
      normalizeElement(child, `${path}.${i}`, ids));
  } else if (out.type === 'video') {
    if (element.source === undefined || element.source === null || element.source === '')
      throw new Error(`screen: video element ${path} needs a source (video element, MediaStream or URL)`);
    const fit = element.fit ?? 'cover';
    if (!['cover', 'contain'].includes(fit))
      throw new Error(`screen: video element ${path} fit must be cover/contain, got ${fit}`);
    if (element.onClick !== undefined && element.onClick !== null && typeof element.onClick !== 'function')
      throw new Error(`screen: video element ${path} onClick must be a function`);
    Object.assign(out, { source: element.source, label: element.label ?? null, fit,
      onClick: element.onClick ?? null, disabled: element.disabled === true });
  } else if (out.type === 'html') {
    const safety = element.safety ?? true;
    if (typeof safety !== 'boolean')
      throw new Error(`screen: html element ${path} safety must be true or false, got ${element.safety}`);
    const sources = ['element', 'html', 'url'].filter((key) => element[key] !== undefined && element[key] !== null);
    if (sources.length !== 1)
      throw new Error(`screen: html element ${path} needs exactly one of element, html or url`);
    if (element.html !== undefined && element.html !== null && typeof element.html !== 'string')
      throw new Error(`screen: html element ${path} html must be a string`);
    if (element.url !== undefined && element.url !== null) {
      let protocol = null;
      try { protocol = new URL(element.url).protocol; } catch { protocol = null; }
      // safety 時は https のみ。false でも javascript: 等の実行系は受けない。
      const allowed = safety ? ['https:'] : ['https:', 'http:'];
      if (!allowed.includes(protocol))
        throw new Error(`screen: html element ${path} url must be ${safety ? 'https' : 'http or https'}, got ${element.url}`);
    }
    if (element.onClick !== undefined && element.onClick !== null && typeof element.onClick !== 'function')
      throw new Error(`screen: html element ${path} onClick must be a function`);
    Object.assign(out, { element: element.element ?? null, html: element.html ?? null,
      url: element.url ?? null, safety,
      label: element.label ?? null, interactive: element.interactive === true,
      onClick: element.onClick ?? null, disabled: element.disabled === true });
  } else if (out.type === 'divider') {
    out.color = element.color ?? null;
  }
  return out;
}

// 表示内容を正規化し、不正な宣言は理由付きで弾く。描画と当たり判定は
// この形だけを見るので、使う側の書き方の揺れが中に入らない。
export function normalizeScreenContent(next = {}) {
  if (!next || typeof next !== 'object' || Array.isArray(next))
    throw new Error('screen: content must be an object with elements');
  for (const key of Object.keys(next))
    if (!['elements', 'padding', 'gap'].includes(key))
      throw new Error(`screen: unknown content key ${key}, use elements`);
  const elements = next.elements ?? [];
  if (!Array.isArray(elements)) throw new Error('screen: elements must be an array');
  const padding = next.padding ?? 0.06;
  if (!(padding >= 0) || padding >= 0.5)
    throw new Error(`screen: padding must be in [0, 0.5), got ${padding}`);
  const gap = next.gap ?? 0.015;
  if (!(gap >= 0) || gap > 0.2)
    throw new Error(`screen: gap must be in [0, 0.2], got ${gap}`);
  const ids = new Set();
  return { elements: elements.map((el, i) => normalizeElement(el, String(i), ids)), padding, gap };
}

// 文字幅の見積もり（em単位）。canvasが無いレイアウト計算でも折り返し
// 行数を数えられるよう、全角は1、半角は0.55、空白は0.3とする。
// 実際の描画はcanvasの実測で折り返すので、ここは高さ確保のための近似。
function charEm(ch) {
  if (ch === ' ' || ch === '\u3000') return ch === ' ' ? 0.3 : 1;
  return /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/.test(ch) ? 1 : 0.55;
}

// 幅（UV）と文字サイズから折り返し行数を数える。aspectはパネルの
// 高さ/幅。文字の横幅はパネル高さ基準のフォントサイズにaspectを
// 掛けたものがUV幅になる。
export function wrappedLineCount(text, width, fontSize, aspect = 0.625) {
  const capacity = Math.max(1, width / (aspect * fontSize));
  let lines = 0;
  for (const paragraph of String(text).split('\n')) {
    lines += 1;
    let used = 0;
    for (const ch of paragraph) {
      const w = charEm(ch);
      if (used + w > capacity && used > 0) { lines += 1; used = w; }
      else used += w;
    }
  }
  return lines;
}

function measureHeight(element, width, aspect) {
  if (element.height) return element.height;
  const fontScale = element.style?.fontScale ?? 1;
  if (element.type === 'text') {
    const lines = wrappedLineCount(element.text, width,
      TEXT_FONT[element.size] * fontScale, aspect);
    return TEXT_HEIGHT[element.size] * fontScale * lines;
  }
  if (element.type === 'button') {
    const lines = wrappedLineCount(element.label, width * 0.94,
      BUTTON_FONT * fontScale, aspect);
    return Math.max(0.12, lines * BUTTON_FONT * fontScale * 1.24 + 0.035);
  }
  if (element.type === 'row') {
    const widths = rowChildWidths(element, width);
    return Math.max(...element.children.map((c, i) => measureHeight(c, widths[i], aspect)));
  }
  if (element.type === 'column') {
    return element.children.reduce((sum, c) =>
      sum + measureHeight(c, columnChildWidth(c, width), aspect), 0)
      + element.gap * Math.max(0, element.children.length - 1);
  }
  if (element.type === 'video' || element.type === 'html') return 0.4;
  return 0.02; // spacer / divider
}

function rowChildWidths(element, width) {
  const flexTotal = element.children.reduce((a, c) => a + (c.flex ?? 1), 0);
  const inner = width - element.gap * (element.children.length - 1);
  return element.children.map((c) => inner * ((c.flex ?? 1) / flexTotal));
}

function columnChildWidth(child, width) {
  return child.width ? Math.min(width, child.width) : width;
}

function place(element, x, y, width, height, entries, aspect) {
  if (element.type === 'row') {
    const widths = rowChildWidths(element, width);
    let cx = x;
    element.children.forEach((child, i) => {
      place(child, cx, y, widths[i], height, entries, aspect);
      cx += widths[i] + element.gap;
    });
    return;
  }
  if (element.type === 'column') {
    const measured = element.children.map((c) =>
      measureHeight(c, columnChildWidth(c, width), aspect));
    const total = measured.reduce((a, b) => a + b, 0)
      + element.gap * Math.max(0, element.children.length - 1);
    const scale = total > 0 ? height / total : 1;
    let cy = y;
    element.children.forEach((child, i) => {
      const cw = columnChildWidth(child, width);
      const cx = child.alignSelf === 'center' ? x + (width - cw) / 2
        : child.alignSelf === 'right' ? x + width - cw : x;
      place(child, cx, cy, cw, measured[i] * scale, entries, aspect);
      cy += (measured[i] + element.gap) * scale;
    });
    return;
  }
  entries.push({ element, rect: { x, y, width, height } });
}

// 要素の矩形（UV座標、v は上から）を平らな一覧で返す。描画と当たり
// 判定で同じ配置を使う。入りきらない場合は全体を比例縮小する。
// aspect（高さ/幅）は折り返し行数の見積もりに使う。
export function screenLayout(content, aspect = 0.625) {
  return layoutNormalized(normalizeScreenContent(
    Array.isArray(content) ? { elements: content } : content), aspect);
}

// 正規化済み内容の配置。createScreen は setContent のときに1回だけ
// 計算してキャッシュし、毎フレームの update / pick / render:rate では
// 再正規化も再配置もしない（静止スクリーンの毎フレーム処理をほぼゼロに）。
function layoutNormalized(normalizedContent, aspect) {
  const normalized = normalizedContent.elements;
  const gap = normalizedContent.gap;
  const padding = normalizedContent.padding;
  const top = 0.04;
  const available = 0.92;
  const full = 1 - padding * 2;
  const widths = normalized.map((el) => columnChildWidth(el, full));
  const heights = normalized.map((el, i) => measureHeight(el, widths[i], aspect));
  const total = heights.reduce((a, b) => a + b, 0) + gap * Math.max(0, normalized.length - 1);
  const scale = total > available ? available / total : 1;
  const entries = [];
  let y = top;
  normalized.forEach((element, i) => {
    const height = heights[i] * scale;
    const width = widths[i];
    const x = element.alignSelf === 'center' ? padding + (full - width) / 2
      : element.alignSelf === 'right' ? padding + full - width : padding;
    place(element, x, y, width, height, entries, aspect);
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
    : position && typeof position === 'object' && 'x' in position && 'y' in position && 'z' in position
      ? new THREE.Vector3(position.x, position.y, position.z)
      : position?.clone?.();
  if (!v || ![v.x, v.y, v.z].every(Number.isFinite))
    throw new Error('screen: position must be [x, y, z], { x, y, z } or a Vector3 with finite values');
  return v;
};


// 面の区画に重ねた w×h ピクセルの要素を、画面の位置へ写す CSS の matrix3d。
// 4隅ではなく行列から求めるため、面の一部がカメラの後ろにあっても崩れない。
// back が true なら、裏側から正しい向きで読めるように左右を入れ替える。
const projection = new THREE.Matrix4();
export function sectionTransform(w, h, rect, size, matrixWorld, camera, viewport, back = false) {
  const [width, height] = size, side = back ? -1 : 1;
  const e = projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(matrixWorld).elements;
  // 要素の (x, y, 1) を、面の上の位置を経て、画面の同次座標へ写す
  const column = (x, y, z, one) => {
    const at = (row) => e[row] * x + e[row + 4] * y + e[row + 8] * z + e[row + 12] * one;
    const depth = at(3);
    return `${((at(0) + depth) / 2) * viewport.width},${((depth - at(1)) / 2) * viewport.height},0,${depth}`;
  };
  return `matrix3d(${column((side * rect.width * width) / w, 0, 0, 0)},${column(0, (-rect.height * height) / h, 0, 0)},0,0,1,0,${
    column(side * (rect.x - 0.5) * width, (0.5 - rect.y) * height, side * 0.001, 1)})`;
}

export function createScreen(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error('screen: options must be an object');
  rejectUnknownKeys(options, OPTION_KEYS, 'option');
  const {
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
    sides = 'both',
    opacity = 1,
    background = 'rgba(8, 32, 48, 0.92)',
    floating = false,
    glow: showGlow = false,
    pedestal = false,
    includeTransparentOccluders = false,
    occlusionRoots = [],
    onElement = null
  } = options;
  if (!group?.add) throw new Error('screen: group is required');
  if (!Array.isArray(occlusionRoots) || occlusionRoots.some((item) => !item?.traverse))
    throw new Error('screen: occlusionRoots must be an array of Object3D roots');
  if (!Number.isFinite(rotationY))
    throw new Error(`screen: rotationY must be finite, got ${rotationY}`);
  if (typeof accent !== 'string' || !accent)
    throw new Error('screen: accent must be a non-empty string');
  if (!(width > 0) || !(height > 0))
    throw new Error(`screen: width and height must be positive, got ${width} x ${height}`);
  if (!(reach > 0)) throw new Error(`screen: reach must be positive, got ${reach}`);
  if (!['both', 'front', 'double'].includes(sides))
    throw new Error(`screen: sides must be both/front/double, got ${sides}`);
  if (onElement !== null)
    throw new Error('screen: onElement is removed; put onClick on each button element');
  if (!(opacity >= 0) || opacity > 1)
    throw new Error(`screen: opacity must be in [0, 1], got ${opacity}`);
  if (typeof floating !== 'boolean')
    throw new Error(`screen: floating must be a boolean, got ${floating}`);
  if (typeof background !== 'string' || !background)
    throw new Error('screen: background must be a non-empty string');
  if (typeof canClick !== 'function')
    throw new Error('screen: canClick must be a function');
  const origin = toVector3(position);

  const root = new THREE.Group();
  root.position.copy(origin);
  root.rotation.y = rotationY;
  group.add(root);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.round((1024 * height) / width);
  // 読み戻し（getImageData）はしないので willReadFrequently は付けない。
  // 付けるとブラウザによってはCPU側バッキングを強制しアップロードが遅くなる。
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity,
      side: sides === 'double' ? THREE.DoubleSide : THREE.FrontSide,
      depthWrite: false
    })
  );
  root.add(panel);
  // 'both' は裏向きのパネルを重ねる。同じテクスチャを裏側から正向きに
  // 読めるようにし、裏から押したボタンも見た目通りに当たる。
  let backPanel = null;
  if (sides === 'both') {
    backPanel = new THREE.Mesh(panel.geometry, panel.material);
    backPanel.rotation.y = Math.PI;
    backPanel.position.z = -0.002;
    root.add(backPanel);
  }
  const glow = showGlow ? new THREE.Mesh(
    new THREE.PlaneGeometry(width + 0.12, height + 0.12),
    new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.16,
      side: sides === 'front' ? THREE.FrontSide : THREE.DoubleSide,
      depthWrite: false
    })
  ) : null;
  if (glow) {
    glow.position.z = -0.02;
    glow.renderOrder = -1; // 裏から見てもパネルの下に描く
    root.add(glow);
  }
  // 投影台座。浮いている表示だと分かるように、パネルの下に置く。
  const base = pedestal ? new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.45, 0.18, 24),
    new THREE.MeshStandardMaterial({ color: 0x22384a, roughness: 0.5, metalness: 0.4 })
  ) : null;
  if (base) {
    base.position.y = -height / 2 - 0.55;
    root.add(base);
  }
  const beam = pedestal ? new THREE.Mesh(
    new THREE.ConeGeometry(width * 0.42, 0.55, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  ) : null;
  if (beam) {
    beam.position.y = -height / 2 - 0.28;
    root.add(beam);
  }

  let content = normalizeScreenContent();
  let contentKey = null;
  let hovered = -1; // 狙っているボタンの、配置の中での番号
  // 配置は setContent 時に1回だけ計算してキャッシュする。
  let cachedLayout = layoutNormalized(content, height / width);
  let hasVideo = false;
  let hasHtml = false;
  let htmlEntries = [];
  let currentCamera = camera;
  let disposed = false;
  let elapsed = 0;
  const offs = [];

  // 部屋ごと非表示になっている場合も、見えていないとみなす
  const isShown = () => {
    if (disposed) return false;
    for (let node = root; node; node = node.parent) if (!node.visible) return false;
    return true;
  };
  // カメラがパネルの表側（+Z側）にいるか
  const eye = new THREE.Vector3();
  const facingCamera = (cam) => root.worldToLocal(eye.setFromMatrixPosition(cam.matrixWorld)).z > 0;

  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const layout = () => cachedLayout;
  // NDC（-1..1）から当たったものを返す。外れたら null。
  // テストや VR 入力からも使える。disabled は当たらない。
  // 届く距離は、body（アバターの足元の位置）があればそこから、なければカメラから測る。
  const withinReach = (hit, body) => {
    if (!body) return hit.distance <= reach;
    const { x, y, z } = hit.point;
    return Math.hypot(x - body.x, y - THREE.MathUtils.clamp(y, body.y, body.y + BODY_HEIGHT), z - body.z) <= reach;
  };
  // 面に当たれば { element, rect } を返す。押せる要素の上でなければ element は null
  const aimAt = (ndc, cam, body) => {
    if (!cam || (sides === 'front' && !facingCamera(cam))) return null;
    ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), cam);
    const hit = ray.intersectObjects(backPanel ? [panel, backPanel] : [panel], false)[0];
    if (!hit?.uv || !withinReach(hit, body)) return null;
    const u = hit.uv.x;
    const v = 1 - hit.uv.y;
    const entries = layout();
    for (let i = entries.length - 1; i >= 0; i--) {
      const { element, rect } = entries[i];
      if (!element.onClick || element.disabled) continue;
      if (u >= rect.x && u <= rect.x + rect.width && v >= rect.y && v <= rect.y + rect.height)
        return { element, rect };
    }
    return { element: null, rect: null };
  };
  const pick = (ndc, cam = currentCamera, body = null) => {
    const hit = aimAt(ndc, cam, body);
    return hit?.element ? hit : null;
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


  // video / html 要素の実体。setContent のたびに宣言と突き合わせ、
  // 消えた区画の動画・DOMは後始末する。キーは source/element/url。
  const resources = new Map();
  const resourceKey = (element) => element.type === 'video'
    ? ['video', element.source] : ['html', element.element ?? element.html ?? element.url];
  function makeResource(element) {
    if (element.type === 'video') {
      let video = element.source;
      let owned = false;
      if (typeof element.source === 'string' || element.source?.getTracks) {
        video = document.createElement('video');
        owned = true;
        video.muted = true;
        video.playsInline = true;
        video.loop = true;
        if (typeof element.source === 'string') {
          video.addEventListener?.('error', () => {
            if (video.getAttribute('src')) console.warn(`[metaroom] screen: 動画を読み込めません: ${element.source}`);
          });
          video.src = element.source;
        }
        else video.srcObject = element.source;
        video.play?.().catch?.(() => {});
      }
      // canvasへ毎フレーム描かず、VideoTextureの別メッシュで貼る。
      const texture = new THREE.VideoTexture(video);
      texture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshBasicMaterial({
        map: texture, transparent: true, opacity, toneMapped: false, depthWrite: false,
        side: sides === 'double' ? THREE.DoubleSide : THREE.FrontSide
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
      mesh.position.z = 0.002;
      root.add(mesh);
      let backMesh = null;
      if (sides === 'both') {
        backMesh = new THREE.Mesh(mesh.geometry, material);
        backMesh.rotation.y = Math.PI;
        backMesh.position.z = -0.004;
        root.add(backMesh);
      }
      return { video, texture, mesh, backMesh, aspect: 0, dispose() {
        root.remove(mesh);
        if (backMesh) root.remove(backMesh);
        mesh.geometry.dispose();
        material.dispose();
        texture.dispose();
        if (owned) { video.pause?.(); video.srcObject = null; video.removeAttribute?.('src'); }
      } };
    }
    let node = element.element;
    let owned = false;
    if (!node) {
      node = document.createElement('iframe');
      owned = true;
      if (element.safety) {
        // 空の sandbox = スクリプト・同一オリジン・フォーム・ポップアップ等を全て禁止。
        node.setAttribute?.('sandbox', '');
        node.setAttribute?.('referrerpolicy', 'no-referrer');
      } else {
        node.setAttribute?.('allow', 'fullscreen');
      }
      if (element.html !== null && element.html !== undefined) node.srcdoc = element.html;
      else node.src = element.url;
    } else if (element.safety) {
      node = sanitizeHtmlNode(node);
      owned = true;
    }
    const wrapper = document.createElement('div');
    wrapper.className = 'metaroom-screen-element';
    Object.assign(wrapper.style, {
      position: 'fixed', left: '0', top: '0', width: '640px', height: '360px',
      transformOrigin: '0 0', zIndex: element.interactive ? '30' : '-1', visibility: 'hidden',
      pointerEvents: element.interactive ? 'auto' : 'none',
      touchAction: element.interactive ? 'pan-y' : 'auto'
    });
    if (node.style) Object.assign(node.style, { width: '100%', height: '100%', border: '0' });
    wrapper.append?.(node);
    document.body?.append?.(wrapper);
    return { wrapper, node, safety: element.safety, dispose() { wrapper.remove?.(); if (!owned && node.remove) node.remove(); } };
  }
  // videoメッシュを区画へ合わせる。coverはテクスチャの切り取り、containは
  // メッシュ自体を映像の縦横比に縮める。映像の大きさが判明したら1回だけ直す。
  function placeVideo(resource, element, rect) {
    if (!resource?.mesh) return;
    resource.rect = rect;
    resource.fit = element.fit;
    const vw = resource.video?.videoWidth ?? 0;
    const vh = resource.video?.videoHeight ?? 0;
    const rectW = rect.width * width;
    const rectH = rect.height * height;
    let w = rectW;
    let h = rectH;
    if (vw > 0 && vh > 0) {
      resource.aspect = vw / vh;
      const rectAspect = rectW / rectH;
      if (element.fit === 'contain') {
        if (resource.aspect > rectAspect) h = rectW / resource.aspect;
        else w = rectH * resource.aspect;
        resource.texture.repeat.set(1, 1);
        resource.texture.offset.set(0, 0);
      } else if (resource.aspect > rectAspect) {
        const keep = rectAspect / resource.aspect;
        resource.texture.repeat.set(keep, 1);
        resource.texture.offset.set((1 - keep) / 2, 0);
      } else {
        const keep = resource.aspect / rectAspect;
        resource.texture.repeat.set(1, keep);
        resource.texture.offset.set(0, (1 - keep) / 2);
      }
    }
    const cx = (rect.x + rect.width / 2 - 0.5) * width;
    const cy = (0.5 - (rect.y + rect.height / 2)) * height;
    for (const mesh of [resource.mesh, resource.backMesh]) {
      if (!mesh) continue;
      mesh.scale.set(w, h, 1);
      mesh.position.x = cx;
      mesh.position.y = cy;
    }
  }
  function syncResources() {
    const wanted = new Map();
    for (const { element, rect } of layout()) {
      if (element.type !== 'video' && element.type !== 'html') continue;
      const [kind, identity] = resourceKey(element);
      let byIdentity = wanted.get(kind);
      if (!byIdentity) wanted.set(kind, byIdentity = new Map());
      byIdentity.set(identity, element);
      let mine = resources.get(kind);
      if (!mine) resources.set(kind, mine = new Map());
      // safety を切り替えたら作り直す（sandbox の付け外しは再読み込みが要る）。
      if (mine.has(identity) && element.type === 'html' && mine.get(identity).safety !== element.safety) {
        mine.get(identity).dispose(); mine.delete(identity);
      }
      if (!mine.has(identity)) mine.set(identity, makeResource(element));
      if (element.type === 'video') placeVideo(mine.get(identity), element, rect);
    }
    for (const [kind, mine] of resources) {
      for (const [identity, resource] of mine) {
        if (!wanted.get(kind)?.has(identity)) { resource.dispose(); mine.delete(identity); }
      }
    }
  }
  const resourceOf = (element) => {
    const [kind, identity] = resourceKey(element);
    return resources.get(kind)?.get(identity);
  };
  // html区画をパネル上の矩形へ射影する。sides が 'front' なら表側だけ、
  // 'both' なら裏側からも正しい向きで、'double' なら裏側では鏡像で見せる。
  let htmlProjectionKey = null;
  let lastOcclusionCheck = 0;
  const occlusionRay = new THREE.Raycaster();
  const occlusionOrigin = new THREE.Vector3();
  const occlusionTarget = new THREE.Vector3();
  const occlusionDirection = new THREE.Vector3();
  const occlusionPlane = new THREE.Plane();
  const occlusionNormal = new THREE.Vector3();
  const occlusionIntersection = new THREE.Vector3();
  function updateHtmlOcclusion() {
    if (!htmlEntries.length) return;
    const now = globalThis.performance?.now?.() ?? Date.now();
    if (now - lastOcclusionCheck < 110) return;
    lastOcclusionCheck = now;
    const roots = [group, ...occlusionRoots];
    currentCamera.updateWorldMatrix?.(true, false);
    root.updateWorldMatrix?.(true, false);
    for (const sceneRoot of roots) sceneRoot.updateWorldMatrix?.(true, true);
    const blockers = collectHtmlOcclusionBlockers(roots, root, includeTransparentOccluders);
    const solid = blockers.filter((mesh) => !isSkinnedOccluder(mesh));
    const skinnedBlocks = createSkinnedOccluder(blockers.filter(isSkinnedOccluder));
    const normal = occlusionNormal.set(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
    occlusionPlane.setFromNormalAndCoplanarPoint(normal, root.localToWorld(new THREE.Vector3(0, 0, 0)));
    occlusionOrigin.setFromMatrixPosition(currentCamera.matrixWorld);
    const front = facingCamera(currentCamera);
    const mirrored = sides === 'both' && !front;

    // 室内側から壁の裏面へ向かうレイも遮蔽として扱う。
    // 判定中だけ DoubleSide にし、描画用マテリアルの設定は処理後に復元する。
    withHtmlOcclusionMaterialsDoubleSided(solid, () => {
      for (const { element, rect } of htmlEntries) {
        const wrapper = resourceOf(element)?.wrapper;
        if (!wrapper || wrapper.style.visibility !== 'visible') continue;
        const pw = 640;
        const ph = Math.max(1, Math.round((pw * rect.height * height) / (rect.width * width)));
        // 12×7のサンプルで壁の遮蔽形状を保ちつつ、レイキャスト負荷を抑える。
        const columns = 12, rows = 7;
        const commands = [];
        for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
          const u = rect.x + (x + 0.5) / columns * rect.width;
          const v = rect.y + (y + 0.5) / rows * rect.height;
          occlusionTarget.set((u - 0.5) * width * (mirrored ? -1 : 1), (0.5 - v) * height, front ? 0.001 : -0.001).applyMatrix4(root.matrixWorld);
          occlusionDirection.copy(occlusionTarget).sub(occlusionOrigin).normalize();
          occlusionRay.set(occlusionOrigin, occlusionDirection);
          const panelDistance = occlusionRay.ray.intersectPlane(occlusionPlane, occlusionIntersection)?.distanceTo(occlusionOrigin)
            ?? occlusionOrigin.distanceTo(occlusionTarget);
          // 画面より奥の物は、三角形を調べる前に除く
          occlusionRay.far = Math.max(0, panelDistance - 0.025);
          const hidden = skinnedBlocks(occlusionRay.ray, occlusionRay.far) || occlusionRay.intersectObjects(solid, false).length > 0;
          if (!hidden) {
            const x0 = x * pw / columns, x1 = (x + 1) * pw / columns;
            const y0 = y * ph / rows, y1 = (y + 1) * ph / rows;
            commands.push(`M${x0} ${y0}H${x1}V${y1}H${x0}Z`);
          }
        }
        if (globalThis.CSS?.supports?.('clip-path', 'path("M0 0H1V1Z")')) {
          wrapper.style.clipPath = commands.length ? `path("${commands.join(' ')}")` : 'inset(100%)';
        } else if (commands.length !== columns * rows) {
          // 部分マスク非対応環境では、壁越し表示を防ぐため全体を隠す。
          wrapper.style.clipPath = 'inset(100%)';
        } else {
          wrapper.style.clipPath = 'none';
        }
      }
    });
  }
  function projectHtml() {
    const entries = htmlEntries;
    if (!entries.length) return;
    root.updateWorldMatrix(true, false);
    currentCamera?.updateWorldMatrix(true, false);
    // 3Dカメラとcanvasの射影はレイアウト viewport 基準。
    // visualViewport はキーボード表示で高さが縮むため、ここに合わせると
    // 3D面とDOM入力欄の倍率・位置がずれてしまう。固定DOMも同じ基準で配置する。
    const viewport = { width: globalThis.innerWidth ?? 0, height: globalThis.innerHeight ?? 0 };
    const front = currentCamera && facingCamera(currentCamera);
    const show = Boolean(currentCamera && viewport.width && (front || sides !== 'front') && isShown());
    const key = show ? [currentCamera.matrixWorld.elements, currentCamera.projectionMatrix.elements,
      root.matrixWorld.elements, viewport.width, viewport.height].join() : 'hidden';
    if (key !== htmlProjectionKey) {
      htmlProjectionKey = key;
      for (const { element, rect } of entries) {
        const style = resourceOf(element)?.wrapper?.style;
        if (!style) continue;
        style.visibility = show ? 'visible' : 'hidden';
        if (!show) continue;
        const pw = 640;
        const ph = Math.max(1, Math.round((pw * rect.height * height) / (rect.width * width)));
        style.width = `${pw}px`;
        style.height = `${ph}px`;
        style.transform = sectionTransform(pw, ph, rect, [width, height], root.matrixWorld, currentCamera, viewport,
          sides === 'both' && !front);
      }
    }
    if (show) updateHtmlOcclusion();
  }

  const TONE_FILL = {
    normal: 'rgba(57, 213, 255, 0.16)',
    success: 'rgba(46, 160, 90, 0.9)',
    warning: 'rgba(190, 140, 40, 0.9)',
    muted: 'rgba(70, 90, 105, 0.55)'
  };
  const drawContent = () => {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = background;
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
        let fontPx = h * TEXT_FONT[element.size] * (element.style?.fontScale ?? 1);
        const fontOf = (px) => `${element.weight === 'bold' ? 'bold ' : ''}${Math.round(px)}px sans-serif`;
        let lines = wrap(element.text, rw, fontOf(fontPx));
        // 明示heightが折り返し行数に足りない場合は切らずに文字を縮める。
        if (lines.length * fontPx * 1.24 > rh && rh > 0) {
          fontPx = rh / (lines.length * 1.24);
          lines = wrap(element.text, rw, fontOf(fontPx));
        }
        ctx.fillStyle = element.style?.color ?? element.color ?? (element.size === 'small' ? '#bfe9ff' : '#ffffff');
        ctx.textAlign = element.align;
        ctx.textBaseline = 'top';
        const textX = element.align === 'center' ? x + rw / 2
          : element.align === 'right' ? x + rw : x;
        ctx.font = fontOf(fontPx);
        lines.forEach((line, i) => ctx.fillText(line, textX, y + i * fontPx * 1.24, rw));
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
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // ラベルは折り返し、行数が高さに収まらない場合は文字を縮める。
        let fontPx = Math.min(rh * 0.42, h * BUTTON_FONT) * (element.style?.fontScale ?? 1);
        let lines = wrap(element.label, rw * 0.94, `bold ${Math.round(fontPx)}px sans-serif`);
        if (lines.length * fontPx * 1.24 > rh * 0.92) {
          fontPx = (rh * 0.92) / (lines.length * 1.24);
          lines = wrap(element.label, rw * 0.94, `bold ${Math.round(fontPx)}px sans-serif`);
        }
        ctx.font = `bold ${Math.max(1, Math.round(fontPx))}px sans-serif`;
        lines.forEach((line, i) => {
          const lineY = y + rh / 2 + (i - (lines.length - 1) / 2) * fontPx * 1.24;
          ctx.fillText(line, x + rw / 2, lineY, rw * 0.94);
        });
        ctx.textBaseline = 'top';
      } else if (element.type === 'video' || element.type === 'html') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.strokeStyle = element.style?.stroke ?? accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x, y, rw, rh, element.style?.radius ?? 12);
        ctx.fill();
        ctx.stroke();
        if (element.label && element.type === 'html') {
          ctx.fillStyle = element.style?.color ?? '#bfe9ff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `${Math.round(h * 0.04)}px sans-serif`;
          ctx.fillText(element.label, x + rw / 2, y + rh / 2, rw * 0.94);
          ctx.textBaseline = 'top';
        }
      } else if (element.type === 'divider') {
        ctx.strokeStyle = element.color ?? accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, y + rh / 2);
        ctx.lineTo(x + rw, y + rh / 2);
        ctx.stroke();
      }
    }
    const target = layout()[hovered];
    if (target) {
      const { x, y, width: rw, height: rh } = target.rect;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.roundRect(x * w, y * h, rw * w, rh * h, target.element.style?.radius ?? 16);
      ctx.fill();
      ctx.stroke();
    }
    texture.needsUpdate = true;
  };
  const setHovered = (index) => {
    if (index === hovered) return;
    hovered = index;
    drawContent();
  };

  // 浮遊はホログラムの性質。floating で on/off でき、動きを減らす設定が
  // 有効なときは指定があっても止める（設定は実行中に変わりうるので毎回見る）。
  const effectiveFloating = () => floating && !reducedMotion.matches;
  const update = (dt) => {
    if (!effectiveFloating() && !hasHtml && !hasVideo) return;
    const entries = layout();
    elapsed += dt;
    if (effectiveFloating()) {
      root.position.y = origin.y + Math.sin(elapsed * 1.4) * 0.045;
      root.rotation.y = rotationY + Math.sin(elapsed * 0.5) * 0.03;
      if (glow) glow.material.opacity = 0.13 + Math.sin(elapsed * 2.2) * 0.04;
    }
    // 映像の大きさが判明した区画だけ、切り取りを1回直す。
    for (const { element, rect } of entries) {
      if (element.type !== 'video') continue;
      const resource = resourceOf(element);
      const vw = resource?.video?.videoWidth ?? 0;
      const vh = resource?.video?.videoHeight ?? 0;
      if (vw > 0 && vh > 0 && resource.aspect !== vw / vh)
        placeVideo(resource, element, rect);
    }
    if (hasHtml) projectHtml();
  };

  const api = {
    root,
    panel,
    backPanel,
    glow,
    sides,
    opacity,
    get floating() { return effectiveFloating(); },
    pick,
    setContent(next = {}) {
      const normalized = normalizeScreenContent(next);
      // 同じ内容なら描き直さない（タイマー等で繰り返し渡されても軽い）。
      const key = JSON.stringify(normalized, (k, v) =>
        (typeof v === 'function' || k === 'source' || k === 'element' ? undefined : v));
      const changed = key !== contentKey;
      content = normalized;
      contentKey = key;
      // onClick 等の新しいクロージャを指すよう、内容が同じでも
      // 配置キャッシュは setContent のたびに作り直す（毎フレームではない）。
      cachedLayout = layoutNormalized(content, height / width);
      hasVideo = cachedLayout.some(({ element }) => element.type === 'video');
      htmlEntries = cachedLayout.filter(({ element }) => element.type === 'html');
      hasHtml = htmlEntries.length > 0;
      syncResources();
      // 狙っている位置のボタンが押せなくなったら、強調を消す
      const target = cachedLayout[hovered]?.element;
      const lost = hovered >= 0 && (!target?.onClick || target.disabled);
      if (lost) hovered = -1;
      if (changed || lost) drawContent();
      htmlProjectionKey = null;
      projectHtml();
    },
    getContent: () => JSON.parse(JSON.stringify(content, (k, v) =>
      (typeof v === 'function' || k === 'source' || k === 'element' ? undefined : v))),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const off of offs.splice(0)) off?.();
      for (const mine of resources.values())
        for (const resource of mine.values()) resource.dispose();
      resources.clear();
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
      if (isShown()) update(dt);
      else if (hasHtml) projectHtml(); // 重ねた要素を隠す
    }, { active: () => isShown() && (effectiveFloating() || hasHtml || hasVideo) });
    if (typeof off === 'function') offs.push(off);
  }
  if (hooks?.filter) {
    const offRate = hooks.filter('render:rate', (rate) =>
      hasVideo ? Math.max(rate, 30) : rate);
    if (typeof offRate === 'function') offs.push(offRate);
    const off = hooks.filter('input:primary-start', (handled, event, body) => {
      if (handled || !currentCamera || !isShown() || !canClick()) return handled;
      if (typeof document !== 'undefined' && document.pointerLockElement) pointer.set(0, 0);
      else {
        const rect = event?.target?.getBoundingClientRect?.();
        if (!rect?.width || !rect?.height) return handled;
        pointer.set(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          1 - ((event.clientY - rect.top) / rect.height) * 2
        );
      }
      const hit = pick(pointer, currentCamera, body);
      if (!hit) return handled;
      hit.element.onClick();
      return true;
    });
    if (typeof off === 'function') offs.push(off);
    // 狙っているボタンを強調し、カーソルの形を決める（src/player/pointer-hover.js）
    const offHover = hooks.filter('input:hover', (state, ndc, body) => {
      const usable = ndc && currentCamera && (!state || state === 'aim') && isShown() &&
        layout().some(({ element }) => element.onClick && !element.disabled) && canClick();
      const hit = usable ? aimAt(ndc, currentCamera, body) : null;
      setHovered(hit?.element ? layout().findIndex(({ element }) => element === hit.element) : -1);
      return hit ? (hit.element ? 'press' : 'aim') : state;
    });
    if (typeof offHover === 'function') offs.push(offHover);
  }
  drawContent();
  return api;
}


export const createScreenSurface = createScreen;
