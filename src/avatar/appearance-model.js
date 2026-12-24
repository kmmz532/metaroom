// アバターの見た目のモデル処理（色・着せ替え・アクセサリ）。
// 本体（初期衣装の適用）とカスタマイズプラグインの両方が使うので src/avatar/ に置く。
// 対応するモデルは、GLB の extras.customize に次の定義を持つ。
//   zones: [{ id, color, label }]           色を変えられる部分と標準の色
//   masks: { 材質の名前: { view, zones } }   塗り分けの画像（bufferView の番号）と、そこに含まれる部分。
//                                           画像の各画素は R: 部分の番号（1 から）、G: 混ざる部分の番号、B: 混ざる割合
//   choices: [{ id, value, label, options: [{ id, label, nodes, covers, morphs }] }]  どれか1つを選ぶ項目。
//                                           covers は、nodes を表示している間だけ隠すメッシュ（省略可）
//   toggles: [{ id, nodes, covers, label }]  外せる部位。covers は、着けている間だけ隠すメッシュ（省略可）
// label は省略でき、省略すると id に応じた文言（metaroom.avatar.customize.*）を表示する。
//
// 設定は { colors: { 部分: '#rrggbb' }, choices: { 項目: 選択肢 }, hidden: [項目] } とし、標準と異なるものだけを持つ
import * as THREE from 'three';
import { materialsOf } from '@metaroom/avatar/avatar-textures.js';

const COLOR = /^#[0-9a-f]{6}$/;
const MAX_LENGTH = 2000;
const MAX_PAINT_LENGTH = 21000;
const CACHE_TIME = 30000;

// 定義との照合の前に、形式と大きさを確かめる（ほかの参加者から届いた値に使用する）
export function readCustomValue(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { colors = {}, choices = {}, hidden = [], paint = [] } = value;
  if (!colors || typeof colors !== 'object' || !choices || typeof choices !== 'object' ||
      !Array.isArray(hidden) || !Array.isArray(paint))
    return null;
  const clean = { colors, choices, hidden, paint };
  return JSON.stringify({ colors, choices, hidden }).length <= MAX_LENGTH &&
    JSON.stringify(paint).length <= MAX_PAINT_LENGTH ? clean : null;
}

// 定義にない項目と、標準と同じ値を除く
export function cleanCustomValue(definition, value) {
  const { colors, choices, hidden, paint } =
    readCustomValue(value) ?? { colors: {}, choices: {}, hidden: [], paint: [] };
  const strokes = cleanPaint(paint);
  const result = { colors: {}, choices: {}, hidden: [], ...(strokes.length ? { paint: strokes } : {}) };
  for (const { id, color } of definition.zones) {
    const next = Object.hasOwn(colors, id) ? String(colors[id]).toLowerCase() : color;
    if (COLOR.test(next) && next !== color) result.colors[id] = next;
  }
  for (const choice of definition.choices) {
    const next = Object.hasOwn(choices, choice.id) ? choices[choice.id] : choice.value;
    if (next !== choice.value && choice.options.some((o) => o.id === next)) result.choices[choice.id] = next;
  }
  result.hidden = definition.toggles.map((t) => t.id).filter((id) => hidden.includes(id));
  return result;
}

// ペイントのストローク: { material, color, size, points: [[u, v], ...] }
// color が null のストロークは消しゴム（下の色に戻す）
// 確かめ終えたストロークは、同じものを返す。描いている途中のストロークは、増えた点だけを足す
const cleanedStrokes = new WeakMap();
const cleanPoints = (points) => points
  .filter((point) => Array.isArray(point) && point.every((n) => Number.isFinite(n)))
  .map(([u, v]) => [Math.round(u * 10000) / 10000, Math.round(v * 10000) / 10000]);
export function cleanPaint(paint) {
  if (!Array.isArray(paint)) return [];
  const result = [];
  for (const stroke of paint.slice(0, 200)) {
    if (!stroke || typeof stroke.material !== 'string' || !Array.isArray(stroke.points)) continue;
    const count = Math.min(500, stroke.points.length);
    const known = cleanedStrokes.get(stroke);
    if (known && known.count <= count) {
      if (known.cleaned !== stroke) known.cleaned.points.push(...cleanPoints(stroke.points.slice(known.count, count)));
      known.count = count;
      result.push(known.cleaned);
      continue;
    }
    const color = typeof stroke.color === 'string' ? stroke.color.toLowerCase() : stroke.color;
    if (color !== null && !COLOR.test(color ?? '')) continue;
    const size = Math.max(0.002, Math.min(0.15, Number(stroke.size) || 0.02));
    const points = cleanPoints(stroke.points.slice(0, count));
    const mode = ['multiply', 'screen', 'overlay'].includes(stroke.mode) ? stroke.mode : undefined;
    if (points.length) {
      const cleaned = { material: stroke.material, color, size, ...(mode ? { mode } : {}), points };
      cleanedStrokes.set(stroke, { cleaned, count });
      cleanedStrokes.set(cleaned, { cleaned, count: 0 });
      result.push(cleaned);
    }
  }
  return result;
}


// UV 三角形から、ブラシが届いてよい画素の集合を作る。
// ブラシを UV 平面の円でそのまま描くと、近くに置かれた別の島
// （前髪のそばの後ろ髪や小さい破片）まで塗ってしまう。
// 島（UV の辺でつながった三角形のまとまり）ごとに画素を色分けして
// おき、塗るときは中心と同じ島の画素だけを許可する。島の外の余白は
// にじみ防止に2画素だけ許す（ほかの島の画素は含めない）。
// 同じ画素を共有する島同士はテクスチャ上分離できない。そこを塗ると
// 別の場所まで色がつくため、共有画素は塗らない（再生成したアバターで
// 場所が分かれるまでの安全策）。線や点に潰れた部品も同じ理由で塗らない。
// 画素の色分けは最初に一度だけ行う。塗るたびに島をたどると、髪の
// ように三角形が多い材質ではスマホで固まってしまう。
export function createUvIslandMask(triangles, width, height) {
  const seen = new Map();
  const tris = [];
  for (let i = 0; i + 5 < triangles.length; i += 6) {
    const tri = [...triangles.slice(i, i + 6)];
    if (!tri.every(Number.isFinite)) continue;
    let key = 0;
    for (const n of tri) key = (key * 1000003 + Math.round(n * 100000)) % 9007199254740991;
    const bucket = seen.get(key) ?? [];
    if (bucket.some((other) => other.every((n, k) => Math.round(n * 100000) === Math.round(tri[k] * 100000)))) continue;
    bucket.push(tri);
    seen.set(key, bucket);
    tris.push(tri);
  }
  // UV の辺を共有する三角形同士をつなぐ（継ぎ目では辺の UV が違うので切れる）
  const neighbours = tris.map(() => []);
  const edges = new Map();
  const pointIds = new Map();
  const pointId = (t, k) => {
    const key = Math.round(t[k * 2] * 100000) * 1000001 + Math.round(t[k * 2 + 1] * 100000);
    if (!pointIds.has(key)) pointIds.set(key, pointIds.size);
    return pointIds.get(key);
  };
  tris.forEach((t, i) => {
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const [pa, pb] = [pointId(t, a), pointId(t, b)].sort((x, y) => x - y);
      const key = pa * 1000000 + pb;
      const other = edges.get(key);
      if (other === undefined) edges.set(key, i);
      else if (other !== i) { neighbours[i].push(other); neighbours[other].push(i); }
    }
  });
  // つながった三角形ごとに島の番号を振る
  const islandOf = new Int32Array(tris.length).fill(-1);
  let islands = 0;
  for (let start = 0; start < tris.length; start++) {
    if (islandOf[start] >= 0) continue;
    const stack = [start];
    islandOf[start] = islands;
    while (stack.length) {
      const i = stack.pop();
      for (const next of neighbours[i])
        if (islandOf[next] < 0) { islandOf[next] = islands; stack.push(next); }
    }
    islands++;
  }
  const contains = (t, u, v) => {
    const [ax, ay, bx, by, cx, cy] = t;
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(den) < 1e-12) return false;
    const a = ((by - cy) * (u - cx) + (cx - bx) * (v - cy)) / den;
    const b = ((cy - ay) * (u - cx) + (ax - cx) * (v - cy)) / den;
    return a >= -1e-6 && b >= -1e-6 && a + b <= 1 + 1e-6;
  };
  // 中心点を含む三角形を探すための格子
  const CELL = 1 / 32;
  const grid = new Map();
  tris.forEach((t, i) => {
    const xs = [t[0], t[2], t[4]];
    const ys = [t[1], t[3], t[5]];
    for (let gx = Math.floor(Math.min(...xs) / CELL); gx <= Math.floor(Math.max(...xs) / CELL); gx++)
      for (let gy = Math.floor(Math.min(...ys) / CELL); gy <= Math.floor(Math.max(...ys) / CELL); gy++) {
        const key = gx * 1000 + gy;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(i);
      }
  });
  const triangleAt = (u, v) => {
    const candidates = grid.get(Math.floor(u / CELL) * 1000 + Math.floor(v / CELL)) ?? [];
    return candidates.find((i) => contains(tris[i], u, v)) ?? -1;
  };
  const islandAt = (u, v) => {
    const i = triangleAt(u, v);
    return i < 0 ? -1 : islandOf[i];
  };
  // 画素ごとの島番号。-1 はどの島にも属さない余白、-2 は複数の島が
  // 同じ画素を共有している（分離できないので塗らない）
  const pixelIsland = new Int32Array(width * height).fill(-1);
  // 三角形を1行ずつ塗る（画素ごとに内外判定するとスマホで固まる）
  tris.forEach((t, i) => {
    const island = islandOf[i];
    const px = [t[0] * width, t[2] * width, t[4] * width];
    const py = [t[1] * height, t[3] * height, t[5] * height];
    const y0 = Math.max(0, Math.floor(Math.min(...py)));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(...py)));
    for (let y = y0; y <= y1; y++) {
      const cy = y + 0.5;
      let lo = Infinity;
      let hi = -Infinity;
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        if ((py[a] <= cy && cy < py[b]) || (py[b] <= cy && cy < py[a])) {
          const x = px[a] + (px[b] - px[a]) * (cy - py[a]) / (py[b] - py[a]);
          if (x < lo) lo = x;
          if (x > hi) hi = x;
        }
      }
      if (lo > hi) continue;
      const x0 = Math.max(0, Math.ceil(lo - 0.5));
      const x1 = Math.min(width - 1, Math.floor(hi - 0.5));
      for (let x = x0; x <= x1; x++) {
        const at = y * width + x;
        if (pixelIsland[at] === -1) pixelIsland[at] = island;
        else if (pixelIsland[at] !== island) pixelIsland[at] = -2;
      }
    }
  });
  // 島の外の余白を2画素だけ島に含める（縮小表示で縁がにじまないように）
  let frontier = [];
  for (let at = 0; at < pixelIsland.length; at++) if (pixelIsland[at] >= 0) frontier.push(at);
  for (let step = 0; step < 2; step++) {
    const next = [];
    for (const at of frontier) {
      const x = at % width;
      for (const near of [x + 1 < width ? at + 1 : -1, x > 0 ? at - 1 : -1, at + width, at - width]) {
        if (near < 0 || near >= pixelIsland.length || pixelIsland[near] !== -1) continue;
        pixelIsland[near] = pixelIsland[at];
        next.push(near);
      }
    }
    frontier = next;
  }
  return {
    triangleAt,
    islandAt,
    pixelIsland,
    // 2点が同じ島にあるか（島をまたぐ補間の禁止用）
    reachable(u1, v1, u2, v2) {
      const from = islandAt(u1, v1);
      return from >= 0 && from === islandAt(u2, v2);
    }
  };
}

// ストロークごとに、画素の描く前の色と覆った割合を控える作業領域。画像ごとに1つを使い回す
const scratches = new WeakMap();
function scratchFor(data) {
  let scratch = scratches.get(data);
  if (!scratch) {
    const count = data.length / 4;
    scratch = { stroke: new Uint32Array(count), amount: new Uint8Array(count), before: new Uint8Array(data.length), last: 0 };
    scratches.set(data, scratch);
  }
  return scratch;
}

// ストロークを画像に描く。base は消しゴムで戻す元の画素。
// mask（createUvIslandMask）があるときは、触れた点と同じ UV 島の画素だけを描く。
// progress を渡すと、同じストロークの続き（progress.points 番目以降の点）だけを描き足す。
// 縁は画素を覆う割合で混ぜる。同じ画素には最も濃い割合で一度だけ重ねるため、乗算なども濃くなりすぎない。
export function stampStroke(data, width, height, stroke, base, mask = null, progress = {}) {
  const radius = Math.max(1, stroke.size * width);
  const color = stroke.color ? rgb(stroke.color) : null;
  const scratch = scratchFor(data);
  const id = (progress.id ??= ++scratch.last);
  const blend = (baseValue, paintValue) => {
    const b = baseValue / 255;
    const p = paintValue / 255;
    const result = stroke.mode === 'multiply' ? b * p
      : stroke.mode === 'screen' ? 1 - (1 - b) * (1 - p)
      : stroke.mode === 'overlay' ? (b < 0.5 ? 2 * b * p : 1 - 2 * (1 - b) * (1 - p))
      : p;
    return result * 255;
  };
  const cover = (at, amount) => {
    const i = at * 4;
    if (scratch.stroke[at] !== id) {
      scratch.stroke[at] = id;
      scratch.amount[at] = 0;
      for (let c = 0; c < 4; c++) scratch.before[i + c] = data[i + c];
    }
    if (amount <= scratch.amount[at]) return;
    scratch.amount[at] = amount;
    for (let c = 0; c < 4; c++) {
      const from = scratch.before[i + c];
      const target = color ? (c < 3 ? blend(from, color[c]) : 255) : base[i + c];
      data[i + c] = Math.round(from + (target - from) * amount / 255);
    }
  };
  const outer = (radius + 0.5) ** 2;
  // 2点を結ぶ太さ radius の線（同じ点なら円）を描く
  const line = ([u0, v0], [u1, v1]) => {
    const island = mask ? mask.islandAt(u1, v1) : 0;
    if (island < 0 || (!color && !base)) return;
    const ax = u0 * width;
    const ay = v0 * height;
    const dx = u1 * width - ax;
    const dy = v1 * height - ay;
    const length = dx * dx + dy * dy;
    const reach = radius + 1;
    const x0 = Math.max(0, Math.floor(Math.min(ax, ax + dx) - reach));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(ax, ax + dx) + reach));
    const y0 = Math.max(0, Math.floor(Math.min(ay, ay + dy) - reach));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(ay, ay + dy) + reach));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const at = y * width + x;
        if (scratch.stroke[at] === id && scratch.amount[at] === 255) continue;
        if (mask && mask.pixelIsland[at] !== island) continue;
        const px = x + 0.5 - ax;
        const py = y + 0.5 - ay;
        const t = length ? Math.min(1, Math.max(0, (px * dx + py * dy) / length)) : 0;
        const ex = px - dx * t;
        const ey = py - dy * t;
        const distance = ex * ex + ey * ey;
        if (distance < outer) cover(at, Math.round(Math.min(1, radius + 0.5 - Math.sqrt(distance)) * 255));
      }
  };
  for (let i = progress.points ?? 0; i < stroke.points.length; i++) {
    const point = stroke.points[i];
    const previous = stroke.points[i - 1];
    // UV の島をまたいだ移動は結ばない（間の島＝後ろ髪などを塗ってしまう）
    const joined = previous && Math.hypot(point[0] - previous[0], point[1] - previous[1]) < 0.08 &&
      (!mask || mask.reachable(previous[0], previous[1], point[0], point[1]));
    line(joined ? previous : point, point);
  }
  progress.points = stroke.points.length;
}

// GLTFLoader の parser から定義を読む。対応していないモデルでは null を返す
export function readCustomization(parser) {
  const source = parser.json.extras?.customize;
  if (!Array.isArray(source?.zones) || !source.zones.every((z) => COLOR.test(z.color))) return null;
  const layers = new Map();
  for (const [material, { view, zones }] of Object.entries(source.masks ?? {}))
    layers.set(material, { zones, mask: () => parser.getDependency('bufferView', view) });
  return { zones: source.zones, choices: source.choices ?? [], toggles: source.toggles ?? [], layers };
}

export function createAppearanceProvider(invalidate) {
  const definitions = new WeakMap();
  const definitionFor = (parser) => {
    if (!definitions.has(parser)) definitions.set(parser, readCustomization(parser));
    return definitions.get(parser);
  };
  return {
    supports: (parser) => Boolean(definitionFor(parser)),
    create(parser, model, options) {
      const definition = definitionFor(parser);
      return definition && Object.assign(createCustomizer(definition, model, { ...options, invalidate }), { definition });
    },
    readValue: readCustomValue
  };
}

// 設定 value のときに、選択肢と部位の表示が決めるメッシュの表示状態（名前 → 表示するか）。含まれないメッシュは常に表示する。
// メッシュは、選択肢に選ばれ、属する部位をすべて着けていて、覆う部位を着けていないときに表示する
export function visibleNodes(definition, { choices, hidden }) {
  const visible = new Map();
  const need = (name, condition) => visible.set(name, condition && (visible.get(name) ?? true));
  const worn = [];
  for (const choice of definition.choices) {
    const selected = choice.options.find((o) => o.id === (choices[choice.id] ?? choice.value));
    for (const option of choice.options) {
      for (const name of option.nodes ?? []) need(name, option === selected);
      for (const name of option.covers ?? []) need(name, true);
    }
    if (selected) worn.push(selected);
  }
  for (const { id, nodes, covers = [] } of definition.toggles) {
    const off = hidden.includes(id);
    for (const name of nodes) need(name, !off);
    for (const name of covers) need(name, off);
  }
  // 選択肢の covers は、外した部位（toggles）を反映した後の表示で決める
  for (const { nodes = [], covers = [] } of worn) {
    const shown = nodes.some((name) => visible.get(name));
    for (const name of covers) need(name, !shown);
  }
  return visible;
}

// 着けている物に使われている色の部分。nodes（その色を使うメッシュ）のない部分は、常に含める
export function wornZones(definition, value) {
  const visible = visibleNodes(definition, value);
  return definition.zones.filter(({ nodes }) => !nodes || nodes.some((name) => visible.get(name) ?? true));
}

const rgb = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const luminance = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

export function customizationPalette(zones, colors, previous = {}) {
  const base = [[0, 0, 0], ...zones.map(({ color }) => rgb(color))];
  const target = [[0, 0, 0], ...zones.map(({ id }, i) => (colors[id] ? rgb(colors[id]) : base[i + 1]))];
  const changed = [false, ...zones.map(({ id }) => colors[id] !== previous[id])];
  return { base, target, changed };
}

export function customizationMorphs(definition, choices) {
  return Object.assign({}, ...definition.choices.map(({ id, value, options }) =>
    options.find((option) => option.id === (choices[id] ?? value))?.morphs
  ));
}

// 標準の色 base の絵を、色 target で塗り直す。元の画素の明るさを陰影として使い、
// 元の色味は、標準の色に近い色を選んだときだけ残す。base・target は部分の番号ごとの [r, g, b]（0 番は対象外）。
// changed が true の部分を含む画素だけを書き換える
export function recolorPixels(output, pixels, mask, base, target, changed) {
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  for (let i = 0; i < pixels.length; i += 4) {
    const zone = mask[i];
    const mixed = mask[i + 1];
    if (!zone || !(changed[zone] || (mixed && changed[mixed]))) continue;
    const ratio = mixed ? mask[i + 2] / 255 : 0;
    let distance = 0;
    for (let c = 0; c < 3; c++) {
      a[c] = base[zone][c];
      b[c] = target[zone][c];
      if (ratio) {
        a[c] += (base[mixed][c] - a[c]) * ratio;
        b[c] += (target[mixed][c] - b[c]) * ratio;
      }
      distance = Math.max(distance, Math.abs(a[c] - b[c]));
    }
    const shade = luminance(pixels[i], pixels[i + 1], pixels[i + 2]) / Math.max(1, luminance(a[0], a[1], a[2]));
    const lighten = Math.min(1, Math.max(0, (shade - 1) * 0.5));
    const keep = Math.max(0, 1 - distance / 96);
    for (let c = 0; c < 3; c++) {
      const before = shade <= 1 ? a[c] * shade : a[c] + (255 - a[c]) * lighten;
      const after = shade <= 1 ? b[c] * shade : b[c] + (255 - b[c]) * lighten;
      output[i + c] = after + (pixels[i + c] - before) * keep;
    }
  }
}

// 影の絵が元の絵と別のとき、塗り直した絵に、元の絵と影の絵の比を掛けて影の絵を作る
export function shadePixels(output, painted, pixels, shade) {
  for (let i = 0; i < output.length; i += 4) {
    // 小さな値を足し、黒に近い画素で比が極端になるのを防ぐ
    for (let c = i; c < i + 3; c++) output[c] = painted[c] * (shade[c] + 4) / (pixels[c] + 4);
    output[i + 3] = shade[i + 3];
  }
}

function readPixels(image, width, height, smooth = true) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingEnabled = smooth;
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

// 端末が扱える大きさ。スマートフォンは画素をメモリに持つ余裕が少ない
const maxPaintSize = () => (globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches ? 1024 : 2048);

async function loadPixels(layer, texture, shade) {
  const image = await createImageBitmap(new Blob([await layer.mask()], { type: 'image/png' }), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none'
  });
  // 元の絵と同じ細かさで塗る。縮小すると、色を変えただけで絵がぼやける
  const full = Math.max(1, texture.image.width || image.width, image.width);
  const scale = Math.min(1, maxPaintSize() / Math.max(full, full * image.height / image.width));
  const width = Math.max(1, Math.round(full * scale));
  const height = Math.max(1, Math.round(full * scale * image.height / image.width));
  // 部分の番号を持つ画像のため、補間すると別の部分の番号になる
  const mask = readPixels(image, width, height, false);
  image.close();
  return {
    width, height, mask,
    pixels: readPixels(texture.image, width, height),
    shade: shade ? readPixels(shade.image, width, height) : null
  };
}

// 塗り直しに使う画素。大きいため、しばらく使わなければ破棄する
function cachedPixels(layer, texture, shade) {
  const clear = () => {
    layer.loaded = null;
  };
  if (!layer.loaded) {
    layer.loaded = loadPixels(layer, texture, shade);
    layer.loaded.catch(clear);
  }
  clearTimeout(layer.timer);
  layer.timer = setTimeout(clear, CACHE_TIME);
  return layer.loaded;
}

// 塗り直した画素を、元のテクスチャと同じ設定で使う。
// Canvas 経由だとスマホ復帰時に GPU 側だけ捨てられて黒くなる。
// 画素を CPU 側に持つ DataTexture にし、復帰時の再アップロード対象にする。
function paintedTexture(data, width, height, original) {
  const texture = new THREE.DataTexture(data, width, height);
  for (const key of ['wrapS', 'wrapT', 'magFilter', 'minFilter', 'generateMipmaps',
    'colorSpace', 'flipY', 'anisotropy', 'format', 'type'])
    texture[key] = original[key];
  texture.offset.copy(original.offset);
  texture.repeat.copy(original.repeat);
  texture.center.copy(original.center);
  texture.rotation = original.rotation;
  texture.userData.refreshOnResume = true;
  return texture;
}

const TEXTURE_KEYS = ['map', 'shadeMultiplyTexture'];
// 輪郭線の材質は、元の材質と同じ絵を使う
const layerName = (material) => (material?.name || '').replace(/ \(Outline\)$/, '');

// root（アバターのモデル）に設定を適用する。
// shared: ほかの表示と材質を共有しているとき true とし、色を変えるときに材質を複製する
export function createCustomizer(definition, root, { shared = false, invalidate = () => {} } = {}) {
  const nodes = new Map();
  root.traverse((node) => {
    if (node.name && !nodes.has(node.name)) nodes.set(node.name, node);
  });
  // GLTFLoader は、名前の空白などを置き換える
  const findNode = (name) => nodes.get(THREE.PropertyBinding.sanitizeNodeName(name));
  const painted = new Map(); // 材質の名前 → { colors, data, texture, targets: [{ material, key, original }] }
  const owned = [];
  let value = cleanCustomValue(definition, null);
  let shown = value;
  let running = null;
  let disposed = false;

  function applyShape(next) {
    const morphs = customizationMorphs(definition, next.choices);
    // Reset every known morph first, or switching back to a morph-less
    // option (round eyes) would leave the previous weight applied.
    const names = new Set(definition.choices.flatMap((choice) =>
      choice.options.flatMap((option) => Object.keys(option.morphs ?? {}))));
    for (const name of names)
      root.traverse((mesh) => {
        const index = mesh.morphTargetDictionary?.[name];
        if (index !== undefined) mesh.morphTargetInfluences[index] = morphs[name] ?? 0;
      });
    for (const [name, weight] of Object.entries(morphs))
      root.traverse((mesh) => {
        const index = mesh.morphTargetDictionary?.[name];
        if (index !== undefined) mesh.morphTargetInfluences[index] = weight;
      });
    for (const [name, value] of visibleNodes(definition, next)) {
      const node = findNode(name);
      if (node) node.visible = value;
    }
  }

  // 材質を、このアバターだけが使う複製に置き換える
  function ownMaterials(name) {
    const copies = new Map();
    const own = (material) => {
      if (layerName(material) !== name) return material;
      if (!copies.has(material)) copies.set(material, material.clone());
      return copies.get(material);
    };
    root.traverse((mesh) => {
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
    });
    owned.push(...copies.values());
  }

  function collectTargets(name) {
    if (shared) ownMaterials(name);
    const materials = new Set();
    root.traverse((mesh) => {
      for (const material of materialsOf(mesh)) if (layerName(material) === name) materials.add(material);
    });
    const targets = [];
    for (const material of materials)
      for (const key of TEXTURE_KEYS)
        if (material[key]?.isTexture) targets.push({ material, key, original: material[key] });
    return targets;
  }

  // 材質を使うメッシュの UV 三角形（ペイントを同じ島に閉じ込めるため）
  function uvTriangles(name) {
    const triangles = [];
    const signature = [];
    root.traverse((mesh) => {
      if (!mesh.isMesh || !mesh.geometry?.attributes?.uv) return;
      const materials = [mesh.material].flat();
      const groups = mesh.geometry.groups?.length
        ? mesh.geometry.groups
        : [{ start: 0, count: Infinity, materialIndex: 0 }];
      const uv = mesh.geometry.attributes.uv;
      const index = mesh.geometry.index;
      const total = index ? index.count : uv.count;
      let used = false;
      for (const group of groups) {
        if (layerName(materials[group.materialIndex] ?? materials[0]) !== name) continue;
        used = true;
        const end = Math.min(total, group.start + group.count);
        for (let i = group.start; i + 2 < end; i += 3)
          for (let k = 0; k < 3; k++) {
            const vertex = index ? index.getX(i + k) : i + k;
            triangles.push(uv.getX(vertex), uv.getY(vertex));
          }
      }
      if (used) signature.push(mesh.geometry.uuid);
    });
    return { triangles, signature: signature.join('|') };
  }

  function restoreLayer(layer) {
    for (const { material, key, original } of layer.targets) material[key] = original;
    layer.texture?.dispose();
    layer.shadeTexture?.dispose();
    layer.texture = null;
    layer.shadeTexture = null;
    layer.data = null;
    layer.canvas = null;
    layer.context = null;
    layer.stamped = null;
    layer.basePixels = null;
    layer.baseKey = null;
    layer.baseOutput = null;
    layer.baseColors = null;
    layer.uvMask = null;
    layer.uvMaskKey = null;
    layer.colors = {};
    layer.strokes = null;
  }

  async function paintLayer(name, source, colors, strokes) {
    let layer = painted.get(name);
    const before = layer?.colors ?? {};
    // 何も変えていない層には触らない。材質の複製だけでも描画が壊れる
    if (!layer && !strokes.length && source.zones.every((zone) => !colors[zone])) return;
    if (layer && layer.strokes === strokes &&
        source.zones.every((zone) => colors[zone] === before[zone])) return;
    if (!layer) {
      layer = { colors: {}, data: null, texture: null, targets: collectTargets(name) };
      painted.set(name, layer);
    }
    const original = layer.targets[0]?.original;
    if (!original) return;
    if (source.zones.every((zone) => !colors[zone]) && !strokes.length) {
      restoreLayer(layer);
      return;
    }
    // 影の絵が元の絵と別の材質では、影の絵も塗り直す
    const shadeOriginal = layer.targets.find(({ key, original: texture }) =>
      key === 'shadeMultiplyTexture' && texture.image !== original.image)?.original;
    const { width, height, mask, pixels, shade } = await cachedPixels(source, original, shadeOriginal);
    if (disposed) return;
    const fresh = !layer.texture;
    if (fresh) {
      layer.data = new ImageData(new Uint8ClampedArray(pixels), width, height);
      layer.texture = paintedTexture(layer.data.data, width, height, original);
      if (shade) layer.shadeTexture = paintedTexture(new Uint8ClampedArray(shade), width, height, shadeOriginal);
    }
    // 色の塗り直し結果はキャッシュし、ペイントだけ重ね直す。ペイントがなければ直接書き、控えを持たない
    const colorKey = JSON.stringify(colors);
    if (layer.baseKey !== colorKey || (strokes.length && !layer.basePixels)) {
      const output = strokes.length ? layer.basePixels ?? new Uint8ClampedArray(pixels) : layer.data.data;
      // 同じ控えに前の色が残っていれば、変わった部分だけを塗り直す
      const kept = layer.baseColors && output === layer.baseOutput;
      if (!kept) output.set(pixels);
      const { base, target, changed } = customizationPalette(definition.zones, colors, kept ? layer.baseColors : {});
      recolorPixels(output, pixels, mask, base, target, changed);
      layer.basePixels = strokes.length ? output : null;
      layer.baseOutput = output;
      layer.baseColors = { ...colors };
      layer.baseKey = colorKey;
      layer.stamped = null;
    }
    // UV 島マスクはジオメトリ（前髪の差し替え等）が変わったら作り直す
    let uvMask = null;
    if (strokes.length) {
      const { triangles, signature } = uvTriangles(name);
      const key = `${width}x${height}:${signature}`;
      if (layer.uvMaskKey !== key) {
        layer.uvMask = triangles.length ? createUvIslandMask(triangles, width, height) : null;
        layer.uvMaskKey = key;
      }
      uvMask = layer.uvMask;
    }
    // 前に描いたストロークに続きが加わっただけなら、増えた分だけ描く（塗りながら見えるように）。
    // 同一性で判定する（全ストロークのJSON化は塗るほど重くなる）
    const drawn = layer.stamped;
    if (!strokes.length) {
      if (layer.basePixels) {
        layer.data.data.set(layer.basePixels);
        layer.baseOutput = layer.data.data;
      }
      layer.basePixels = null;
      layer.stamped = null;
    } else {
      if (!drawn || drawn.uvMask !== uvMask || drawn.strokes.length > strokes.length ||
          drawn.strokes.some((stroke, i) => stroke !== strokes[i])) {
        layer.data.data.set(layer.basePixels);
        layer.stamped = { strokes: [], uvMask, progress: {} };
      }
      const { stamped } = layer;
      for (let i = Math.max(0, stamped.strokes.length - 1); i < strokes.length; i++) {
        if (i >= stamped.strokes.length) stamped.progress = {};
        stampStroke(layer.data.data, width, height, strokes[i], layer.basePixels, uvMask, stamped.progress);
      }
      stamped.strokes = strokes;
    }
    layer.texture.needsUpdate = true;
    if (shade) {
      shadePixels(layer.shadeTexture.image.data, layer.data.data, pixels, shade);
      layer.shadeTexture.needsUpdate = true;
    }
    layer.colors = { ...colors };
    layer.strokes = strokes;
    if (fresh) for (const { material, key, original: texture } of layer.targets)
      material[key] = texture.image === shadeOriginal?.image ? layer.shadeTexture : layer.texture;
  }

  async function paint() {
    while (!disposed && shown !== value) {
      const next = value;
      for (const [name, source] of definition.layers) {
        if (disposed) return;
        await paintLayer(name, source, next.colors, (next.paint ?? []).filter((stroke) => stroke.material === name));
      }
      shown = next;
      // Texture decoding can finish after the input frame has been rendered.
      if (!disposed) invalidate();
    }
  }

  applyShape(value);
  return {
    get value() {
      return value;
    },
    // 形はすぐに、色は塗り直しが終わりしだい反映する。塗り直しの間に変わった設定は、最後のものだけを反映する
    set(next) {
      value = cleanCustomValue(definition, next);
      applyShape(value);
      invalidate();
      running ??= paint()
        .catch((error) => {
          shown = value;
          console.warn('アバターの色を変更できませんでした', error);
        })
        .finally(() => {
          running = null;
        });
      return running;
    },
    dispose() {
      disposed = true;
      for (const layer of painted.values()) restoreLayer(layer);
      for (const material of owned) material.dispose();
    }
  };
}
