// 表示中の HTML を Canvas に描く。DOM を重ねられない場所（VR など）で、今ある画面をそのまま見せるために使う。
// 位置と大きさはブラウザーが計算した値を使い、背景・枠・文字・アイコン・画像・入力欄を描く。
// 影・ぼかし・回転と、別サイトの iframe の中身は描かない。
//
//   const painter = createDomPainter({ exclude: (element) => element === canvas });
//   painter.paint(context, document.body, { width, height }); // context の座標は CSS の px
import { splitList, parseGradient } from './css-image.js';

const HIDDEN = { width: 0, height: 0 };
const px = (value) => Number.parseFloat(value) || 0;
const isClear = (color) => !color || color === 'transparent' || /^rgba\(.*,\s*0\)$/.test(color);

// 画像を読んだ後に Canvas を GPU へ送れるか。file: や別サイトの画像を描いた Canvas は送れない
const probe = () => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  return canvas.getContext('2d', { willReadFrequently: true });
};

// background-position の計算済みの値（例: "calc(100% - 10px) 50%"）を、余りの幅と高さから px にする
function placeOf(position, restX, restY, scale) {
  const parts = position.match(/calc\([^)]*\)|\S+/g) ?? [];
  return [restX, restY].map((rest, i) => {
    const text = parts[i] ?? '50%';
    const share = /(-?[\d.]+)%/.exec(text), offset = /([+-]?)\s*(-?[\d.]+)px/.exec(text);
    return (share ? (Number(share[1]) / 100) * rest : 0) + (offset ? Number(offset[2]) * (offset[1] === '-' ? -1 : 1) * scale : 0);
  });
}

export function createDomPainter({ exclude = () => false, onLoad = () => {} } = {}) {
  const readable = new WeakMap();
  const images = new Map(); // url → Image（読めなかったものは null）
  const scratch = document.createElement('canvas');
  let layers = 0;

  function canRead(source) {
    // video と canvas は、後から中身が変わる
    if (readable.has(source)) return readable.get(source);
    let ok = true;
    const test = probe();
    try {
      test.drawImage(source, 0, 0, 1, 1);
      test.getImageData(0, 0, 1, 1);
    } catch {
      ok = false;
    }
    if (source.tagName === 'IMG' || !ok) readable.set(source, ok);
    return ok;
  }
  function loadImage(url) {
    if (images.has(url)) return images.get(url);
    images.set(url, null);
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      if (!canRead(image)) return;
      images.set(url, image);
      onLoad();
    };
    image.src = url;
    return null;
  }

  function roundedPath(context, r, radii) {
    context.beginPath();
    context.roundRect(r.left, r.top, Math.max(0, r.width), Math.max(0, r.height), radii);
  }
  function radiiOf(style, r, scale) {
    const limit = Math.min(r.width, r.height) / 2;
    return ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((corner) => {
      const value = style[`border${corner}Radius`];
      return Math.min(limit, value.includes('%') ? (px(value) / 100) * r.width : px(value) * scale);
    });
  }

  // 背景画像・マスクの1枚を、長方形 r に塗る
  function fillImage(context, spec, r, size, scale, position = '50% 50%') {
    const url = /^url\("?(.*?)"?\)$/.exec(spec);
    if (url) {
      const image = loadImage(url[1]);
      if (!image) return false;
      const [w, h] = [image.naturalWidth || r.width, image.naturalHeight || r.height];
      const ratio = size === 'cover' ? Math.max(r.width / w, r.height / h) : size === 'contain' ? Math.min(r.width / w, r.height / h) : scale;
      let [width, height] = [w * ratio, h * ratio];
      const given = /^([\d.]+)(px|%)(?: ([\d.]+)(px|%))?/.exec(size);
      if (given) {
        const length = (value, unit, whole) => (unit === '%' ? (value / 100) * whole : value * scale);
        width = length(given[1], given[2], r.width);
        height = given[3] ? length(given[3], given[4], r.height) : (width * h) / w;
      }
      const [x, y] = placeOf(position, r.width - width, r.height - height, scale);
      context.save();
      context.beginPath();
      context.rect(r.left, r.top, r.width, r.height);
      context.clip();
      context.drawImage(image, r.left + x, r.top + y, width, height);
      context.restore();
      return true;
    }
    const gradient = parseGradient(spec, r, scale);
    if (!gradient) return false;
    const { type, line, center, radius, from, stops } = gradient;
    const fill = type === 'linear'
      ? context.createLinearGradient(...line)
      : type === 'conic'
        ? context.createConicGradient(from - Math.PI / 2, ...center)
        : context.createRadialGradient(...center, 0, ...center, radius);
    for (const [at, color] of stops) fill.addColorStop(at, color);
    context.fillStyle = fill;
    context.fillRect(r.left, r.top, r.width, r.height);
    return true;
  }
  function fillBackground(context, style, r, radii, scale) {
    const list = style.backgroundImage === 'none' ? [] : splitList(style.backgroundImage);
    if (isClear(style.backgroundColor) && !list.length) return;
    context.save();
    roundedPath(context, r, radii);
    context.clip();
    if (!isClear(style.backgroundColor)) {
      context.fillStyle = style.backgroundColor;
      context.fillRect(r.left, r.top, r.width, r.height);
    }
    const sizes = splitList(style.backgroundSize), positions = splitList(style.backgroundPosition);
    for (let i = list.length - 1; i >= 0; i--) fillImage(context, list[i], r, sizes[i % sizes.length], scale, positions[i % positions.length]);
    context.restore();
  }
  // マスクのある背景は、別の Canvas に塗って抜いてから重ねる
  function paintBox(context, style, r, scale) {
    const radii = radiiOf(style, r, scale);
    const mask = style.maskImage || style.webkitMaskImage || 'none';
    if (mask === 'none') fillBackground(context, style, r, radii, scale);
    else if (r.width >= 1 && r.height >= 1) {
      const zoom = context.getTransform().a;
      scratch.width = Math.ceil(r.width * zoom);
      scratch.height = Math.ceil(r.height * zoom);
      const inner = scratch.getContext('2d');
      inner.scale(zoom, zoom);
      inner.translate(-r.left, -r.top);
      fillBackground(inner, style, r, radii, scale);
      const full = document.createElement('canvas');
      full.width = scratch.width;
      full.height = scratch.height;
      const shape = full.getContext('2d');
      shape.setTransform(inner.getTransform());
      if (fillImage(shape, splitList(mask)[0], r, 'contain', scale)) {
        inner.setTransform(1, 0, 0, 1, 0, 0);
        inner.globalCompositeOperation = 'destination-in';
        inner.drawImage(full, 0, 0);
        context.drawImage(scratch, r.left, r.top, r.width, r.height);
      }
    }
    paintBorder(context, style, r, radii, scale);
    if (style.outlineStyle !== 'none' && px(style.outlineWidth) > 0 && style.outlineStyle !== 'auto') {
      context.strokeStyle = style.outlineColor;
      context.lineWidth = px(style.outlineWidth) * scale;
      roundedPath(context, r, radii);
      context.stroke();
    }
  }
  function paintBorder(context, style, r, radii, scale) {
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map((side) => ({
      width: style[`border${side}Style`] === 'none' ? 0 : px(style[`border${side}Width`]) * scale,
      color: style[`border${side}Color`]
    }));
    if (sides.every(({ width, color }) => !width || isClear(color))) return;
    const [top, right, bottom, left] = sides;
    if (sides.every(({ width, color }) => width === top.width && color === top.color)) {
      const half = top.width / 2;
      context.strokeStyle = top.color;
      context.lineWidth = top.width;
      roundedPath(context, { left: r.left + half, top: r.top + half, width: r.width - top.width, height: r.height - top.width },
        radii.map((value) => Math.max(0, value - half)));
      context.stroke();
      return;
    }
    context.save();
    roundedPath(context, r, radii);
    context.clip();
    const bars = [
      [top, r.left, r.top, r.width, top.width],
      [right, r.left + r.width - right.width, r.top, right.width, r.height],
      [bottom, r.left, r.top + r.height - bottom.width, r.width, bottom.width],
      [left, r.left, r.top, left.width, r.height]
    ];
    for (const [side, ...bar] of bars) {
      if (!side.width || isClear(side.color)) continue;
      context.fillStyle = side.color;
      context.fillRect(...bar);
    }
    context.restore();
  }

  function setFont(context, style) {
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    context.fillStyle = style.color;
    context.textAlign = 'left';
    context.textBaseline = 'alphabetic';
  }
  const transformed = (text, style) =>
    style.textTransform === 'uppercase' ? text.toUpperCase() : style.textTransform === 'lowercase' ? text.toLowerCase() : text;
  // 1行の文字を、ブラウザーが置いた長方形に合わせて描く
  function drawLine(context, text, r, metrics) {
    // 折り畳まれた空白が幅に入っているかは、幅の近い方で決める
    let best = text, error = Infinity;
    const zoom = r.height / (metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent);
    for (const candidate of new Set([text, text.trimStart(), text.trimEnd(), text.trim()])) {
      const difference = Math.abs(context.measureText(candidate).width * zoom - r.width);
      if (difference < error - 0.01) [best, error] = [candidate, difference];
    }
    if (!best) return;
    context.save();
    context.translate(r.left, r.top + metrics.fontBoundingBoxAscent * zoom);
    context.scale(zoom, zoom);
    context.fillText(best, 0, 0);
    context.restore();
  }
  function paintText(context, node, style, clip) {
    const source = node.data;
    if (!source.trim()) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    const whole = range.getBoundingClientRect();
    if (!rects.length || !whole.width || outside(whole, clip)) return;
    setFont(context, style);
    const metrics = context.measureText('あ');
    const keep = style.whiteSpace.startsWith('pre') || style.whiteSpace === 'break-spaces';
    const clean = (text) => transformed(keep ? text.replace(/[\n\r]/g, '') : text.replace(/\s+/g, ' '), style);
    const vertical = style.writingMode.startsWith('vertical');
    if (rects.length === 1 && !vertical) return drawLine(context, clean(source), whole, metrics);
    // 行ごとに分ける。文字ごとの位置を調べ、上端が変わったところで行を変える
    let line = null;
    const flush = () => {
      if (line && !outside(line, clip)) drawLine(context, clean(line.text), line, metrics);
      line = null;
    };
    for (let i = 0; i < source.length; ) {
      const length = source.codePointAt(i) > 0xffff ? 2 : 1;
      range.setStart(node, i);
      range.setEnd(node, i + length);
      const text = source.slice(i, i + length);
      i += length;
      const r = range.getClientRects()[0];
      if (!r || !r.width || !r.height) continue;
      if (vertical) {
        if (!text.trim() || outside(r, clip)) continue;
        const zoom = r.width / (metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent);
        context.save();
        context.translate(r.left + r.width / 2, r.top + r.height / 2);
        context.scale(zoom, zoom);
        if (/[ー―…～〜（）「」『』()\-a-z]/i.test(text)) context.rotate(Math.PI / 2);
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(text, 0, 0);
        context.restore();
        continue;
      }
      if (line && Math.abs(line.top - r.top) > r.height / 2) flush();
      line ??= { text: '', left: r.left, top: r.top, width: 0, height: r.height };
      line.text += text;
      line.width = Math.max(line.width, r.right - line.left);
    }
    flush();
  }
  // 中央または左に、1行の文字を描く（疑似要素・入力欄）
  function paintLabel(context, text, style, r, { center = false, color = style.color, scale = 1 } = {}) {
    if (!text) return;
    setFont(context, style);
    context.save();
    context.beginPath();
    context.rect(r.left, r.top, r.width, r.height);
    if (!center) context.clip();
    context.fillStyle = color;
    context.textAlign = center ? 'center' : 'left';
    // 行の高さの中央に置く。フォントによって、字の中央と行の中央はずれる
    const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = context.measureText(text);
    context.translate(center ? r.left + r.width / 2 : r.left, r.top + r.height / 2);
    context.scale(scale, scale);
    context.fillText(text, 0, (ascent - descent) / 2);
    context.restore();
  }

  function paintPseudo(context, element, name, parentStyle, r, scale) {
    const style = getComputedStyle(element, name);
    if (style.content === 'none' || style.content === 'normal' || style.display === 'none') return;
    const alpha = context.globalAlpha;
    context.globalAlpha = alpha * Number(style.opacity);
    const quoted = /^"((?:[^"\\]|\\.)*)"/.exec(style.content);
    const text = quoted ? quoted[1].replace(/\\(.)/g, '$1') : '';
    const width = px(style.width) * scale, height = px(style.height) * scale;
    let box = r;
    if (style.position === 'absolute' && parentStyle.position !== 'static') {
      box = {
        left: r.left + (px(parentStyle.borderLeftWidth) + px(style.left)) * scale,
        top: r.top + (px(parentStyle.borderTopWidth) + px(style.top)) * scale, width, height
      };
      const move = /^matrix\(([^)]+)\)$/.exec(style.transform);
      if (move) {
        const [, , , , x, y] = move[1].split(',').map(Number);
        box.left += x * scale;
        box.top += y * scale;
      }
    } else if (!text) {
      // 通常の並びの中にある飾りは、要素の先頭か末尾に置かれる
      box = { left: name === '::before' ? r.left : r.left + r.width - width, top: r.top + (r.height - height) / 2, width, height };
    }
    if (box !== r) paintBox(context, style, box, scale);
    const alone = !element.firstChild;
    if (text) {
      if (alone || box !== r) paintLabel(context, text, style, box, { center: true, scale });
      else {
        setFont(context, style);
        const length = context.measureText(text).width * scale;
        const left = name === '::before' ? r.left + px(parentStyle.paddingLeft) * scale : r.left + r.width - px(parentStyle.paddingRight) * scale - length;
        paintLabel(context, text, style, { left, top: r.top, width: length + 2, height: r.height }, { scale });
      }
    }
    context.globalAlpha = alpha;
  }

  function paintInput(context, element, style, r, scale) {
    const { type } = element;
    const accent = style.accentColor === 'auto' ? '#3b82f6' : style.accentColor;
    const plain = style.appearance !== 'none';
    if (type === 'checkbox' || type === 'radio') {
      if (!plain) return;
      const round = type === 'radio' ? r.width / 2 : 3 * scale;
      roundedPath(context, r, round);
      context.fillStyle = element.checked ? accent : '#fff';
      context.fill();
      context.strokeStyle = element.checked ? accent : '#888';
      context.lineWidth = scale;
      context.stroke();
      if (!element.checked) return;
      context.fillStyle = context.strokeStyle = '#fff';
      context.lineWidth = r.width / 7;
      context.beginPath();
      if (type === 'radio') {
        context.arc(r.left + r.width / 2, r.top + r.height / 2, r.width / 5, 0, Math.PI * 2);
        context.fill();
      } else {
        context.moveTo(r.left + r.width * 0.22, r.top + r.height * 0.52);
        context.lineTo(r.left + r.width * 0.42, r.top + r.height * 0.72);
        context.lineTo(r.left + r.width * 0.78, r.top + r.height * 0.3);
        context.stroke();
      }
      return;
    }
    if (type === 'range') {
      const min = Number(element.min || 0), max = Number(element.max || 100);
      const share = max > min ? (Number(element.value) - min) / (max - min) : 0;
      const knob = Math.min(16 * scale, Math.max(12 * scale, r.height));
      const y = r.top + r.height / 2;
      const track = { left: r.left, top: y - 3 * scale, width: r.width, height: 6 * scale };
      roundedPath(context, track, 3 * scale);
      context.fillStyle = 'rgba(148, 163, 184, 0.55)';
      context.fill();
      const x = r.left + knob / 2 + (r.width - knob) * share;
      roundedPath(context, { ...track, width: x - r.left }, 3 * scale);
      context.fillStyle = accent;
      context.fill();
      context.beginPath();
      context.arc(x, y, knob / 2, 0, Math.PI * 2);
      context.fillStyle = '#fff';
      context.fill();
      return;
    }
    if (type === 'color') {
      context.fillStyle = element.value;
      context.fillRect(r.left + 4 * scale, r.top + 4 * scale, r.width - 8 * scale, r.height - 8 * scale);
      return;
    }
    const inside = {
      left: r.left + px(style.paddingLeft) * scale, top: r.top,
      width: r.width - (px(style.paddingLeft) + px(style.paddingRight)) * scale, height: r.height
    };
    if (element.tagName === 'SELECT') {
      paintLabel(context, element.selectedOptions[0]?.textContent.trim(), style, inside, { scale });
      if (plain) paintLabel(context, '▾', style, { ...inside, left: r.left + r.width - 18 * scale, width: 16 * scale }, { scale });
      return;
    }
    const value = type === 'password' ? '•'.repeat(element.value.length) : element.value;
    const color = value ? style.color : getComputedStyle(element, '::placeholder').color;
    const text = value || element.placeholder || '';
    const line = (px(style.lineHeight) || px(style.fontSize) * 1.3) * scale;
    if (element.tagName !== 'TEXTAREA') paintLabel(context, text, style, inside, { color, scale });
    else {
      let top = r.top + px(style.paddingTop) * scale - element.scrollTop * scale;
      context.save();
      context.beginPath();
      context.rect(r.left, r.top, r.width, r.height);
      context.clip();
      setFont(context, style);
      const limit = inside.width / scale;
      for (const paragraph of text.split('\n')) {
        let row = '';
        for (const char of [...paragraph, null]) {
          if (char !== null && context.measureText(row + char).width <= limit) {
            row += char;
            continue;
          }
          paintLabel(context, row, style, { ...inside, top, height: line }, { color, scale });
          setFont(context, style);
          top += line;
          row = char ?? '';
        }
      }
      context.restore();
    }
    if (document.activeElement === element) {
      setFont(context, style);
      const end = Math.min(inside.width, context.measureText(value.split('\n').at(-1)).width * scale);
      context.fillStyle = style.color;
      if (element.tagName !== 'TEXTAREA') context.fillRect(inside.left + end + 1, r.top + r.height * 0.22, 1.5 * scale, r.height * 0.56);
    }
  }

  function paintContent(context, element, style, r, scale) {
    switch (element.tagName) {
      case 'IMG':
      case 'CANVAS':
      case 'VIDEO': {
        const width = element.naturalWidth || element.videoWidth || element.width;
        const height = element.naturalHeight || element.videoHeight || element.height;
        if (!width || !height || (element.tagName === 'IMG' && !element.complete) || !canRead(element)) return true;
        const fit = style.objectFit;
        const ratio = fit === 'cover' ? Math.max(r.width / width, r.height / height) : Math.min(r.width / width, r.height / height);
        const [w, h] = fit === 'cover' || fit === 'contain' || fit === 'scale-down' ? [width * ratio, height * ratio] : [r.width, r.height];
        context.save();
        roundedPath(context, r, radiiOf(style, r, scale));
        context.clip();
        context.drawImage(element, r.left + (r.width - w) / 2, r.top + (r.height - h) / 2, w, h);
        context.restore();
        return true;
      }
      case 'svg': {
        const copy = element.cloneNode(true);
        copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        copy.setAttribute('width', r.width);
        copy.setAttribute('height', r.height);
        copy.setAttribute('style', `color:${style.color};fill:${style.fill};stroke:${style.stroke};stroke-width:${style.strokeWidth}`);
        const image = loadImage(`data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`);
        if (image) context.drawImage(image, r.left, r.top, r.width, r.height);
        return true;
      }
      case 'INPUT':
      case 'SELECT':
      case 'TEXTAREA':
        paintInput(context, element, style, r, scale);
        return true;
      case 'IFRAME':
        context.fillStyle = 'rgba(15, 23, 42, 0.8)';
        context.fillRect(r.left, r.top, r.width, r.height);
        return true;
      default:
        return false;
    }
  }

  const outside = (r, clip) =>
    r.left >= clip.left + clip.width || r.top >= clip.top + clip.height || r.left + r.width <= clip.left || r.top + r.height <= clip.top;
  const intersect = (a, b) => {
    const left = Math.max(a.left, b.left), top = Math.max(a.top, b.top);
    return { left, top, width: Math.max(0, Math.min(a.left + a.width, b.left + b.width) - left),
      height: Math.max(0, Math.min(a.top + a.height, b.top + b.height) - top) };
  };

  // 重なりの順（z-index）は、位置を指定した要素を後に回して再現する。layer は、その要素を集める一覧
  function paintElement(context, element, { alpha, clip, page, layer, top = false }) {
    if (exclude(element)) return;
    const style = getComputedStyle(element);
    if (style.display === 'none') return;
    const opacity = Number(style.opacity);
    if (opacity < 0.01) return;
    const positioned = style.position !== 'static';
    const z = style.zIndex === 'auto' ? 0 : Number(style.zIndex);
    const ownLayer = top || opacity < 1 || (positioned && style.zIndex !== 'auto') || style.position === 'fixed' || style.transform !== 'none';
    const state = { alpha: alpha * opacity, clip: style.position === 'fixed' || top ? page : clip, page };
    if (!top && element.matches('dialog:modal')) {
      layer.top.push(() => paintBody(context, element, style, { ...state, clip: page, layer: null }));
      return;
    }
    if (!top && (positioned || ownLayer)) {
      layer.items.push({ z, paint: () => paintBody(context, element, style, { ...state, layer: ownLayer ? null : layer }) });
      return;
    }
    paintBody(context, element, style, { ...state, layer: top ? null : layer });
  }
  function paintBody(context, element, style, { alpha, clip, page, layer }) {
    const own = layer ? null : { items: [], top: root.top };
    const target = layer ?? own;
    const box = style.display === 'contents' ? HIDDEN : element.getBoundingClientRect();
    const scale = element.offsetWidth > 0 && box.width ? box.width / element.offsetWidth : 1;
    const shown = style.visibility === 'visible' && box.width > 0 && box.height > 0 && !outside(box, clip);
    const clips = style.overflowX !== 'visible' || style.overflowY !== 'visible';
    context.save();
    context.globalAlpha = alpha;
    context.beginPath();
    context.rect(clip.left, clip.top, clip.width, clip.height);
    context.clip();
    layers++;
    let done = false;
    if (shown) {
      if (element.matches('dialog:modal')) {
        const backdrop = getComputedStyle(element, '::backdrop').backgroundColor;
        if (!isClear(backdrop)) {
          context.fillStyle = backdrop;
          context.fillRect(page.left, page.top, page.width, page.height);
        }
      }
      paintBox(context, style, box, scale);
      paintPseudo(context, element, '::before', style, box, scale);
      done = paintContent(context, element, style, box, scale);
    }
    const inner = clips && box.width ? intersect(clip, box) : clip;
    if (!done && !(clips && (outside(box, clip) || !box.width || !box.height))) {
      if (clips) {
        roundedPath(context, box, radiiOf(style, box, scale));
        context.clip();
      }
      const closed = element.tagName === 'DETAILS' && !element.open;
      for (const child of element.childNodes) {
        if (child.nodeType === 3) {
          if (style.visibility === 'visible') paintText(context, child, style, inner);
        } else if (child.nodeType === 1 && !(closed && child.tagName !== 'SUMMARY'))
          paintElement(context, child, { alpha, clip: inner, page, layer: target });
      }
    }
    if (shown) paintPseudo(context, element, '::after', style, box, scale);
    context.restore();
    if (own) for (const item of own.items.sort((a, b) => a.z - b.z)) item.paint();
  }

  let root = { items: [], top: [] };
  return {
    // 描いた要素の数を返す
    paint(context, element, { left = 0, top = 0, width, height }) {
      const page = { left, top, width, height };
      root = { items: [], top: [] };
      layers = 0;
      context.clearRect(left, top, width, height);
      paintElement(context, element, { alpha: 1, clip: page, page, layer: root, top: true });
      for (const paint of root.top) paint();
      return layers;
    }
  };
}
