// カスタマイズプラグインのモデル処理（色・着せ替え・アクセサリ）。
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
import { HAIRSTYLE_MORPHS, cutBangsGeometry, hairstyleChoice, hairstyleDeltas } from './hairstyle.js';

const COLOR = /^#[0-9a-f]{6}$/;
const MAX_LENGTH = 2000;
const CACHE_TIME = 30000;

// 定義との照合の前に、形式と大きさを確かめる（ほかの参加者から届いた値に使用する）
export function readCustomValue(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { colors = {}, choices = {}, hidden = [] } = value;
  if (!colors || typeof colors !== 'object' || !choices || typeof choices !== 'object' || !Array.isArray(hidden))
    return null;
  const clean = { colors, choices, hidden };
  return JSON.stringify(clean).length <= MAX_LENGTH ? clean : null;
}

// 定義にない項目と、標準と同じ値を除く
export function cleanCustomValue(definition, value) {
  const { colors, choices, hidden } = readCustomValue(value) ?? { colors: {}, choices: {}, hidden: [] };
  const result = { colors: {}, choices: {}, hidden: [] };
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

// GLTFLoader の parser から定義を読む。対応していないモデルでは null を返す
export function readCustomization(parser) {
  const source = parser.json.extras?.customize;
  if (!Array.isArray(source?.zones) || !source.zones.every((z) => COLOR.test(z.color))) return null;
  const layers = new Map();
  for (const [material, { view, zones }] of Object.entries(source.masks ?? {}))
    layers.set(material, { zones, mask: () => parser.getDependency('bufferView', view) });
  const choices = [...(source.choices ?? [])];
  // Default avatars get generated hairstyles unless the model defines its own.
  const hairNode = parser.json.nodes?.find((node) => node.name === 'Hair' && node.mesh !== undefined);
  // Generated bangs are for the default avatars, identified by their wardrobe.
  const isDefault = ['top', 'bottom', 'eyes'].every((id) => choices.some((choice) => choice.id === id));
  if (hairNode && isDefault && !choices.some((choice) => choice.id === 'hair'))
    choices.push(hairstyleChoice());
  return { zones: source.zones, choices, toggles: source.toggles ?? [], layers };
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
    for (const option of choice.options) for (const name of option.nodes ?? []) need(name, option === selected);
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

function readPixels(image, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

async function loadPixels(layer, texture) {
  const image = await createImageBitmap(new Blob([await layer.mask()], { type: 'image/png' }), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none'
  });
  const { width, height } = image;
  const mask = readPixels(image, width, height);
  image.close();
  return { width, height, mask, pixels: readPixels(texture.image, width, height) };
}

// 塗り直しに使う画素。大きいため、しばらく使わなければ破棄する
function cachedPixels(layer, texture) {
  const clear = () => {
    layer.loaded = null;
  };
  if (!layer.loaded) {
    layer.loaded = loadPixels(layer, texture);
    layer.loaded.catch(clear);
  }
  clearTimeout(layer.timer);
  layer.timer = setTimeout(clear, CACHE_TIME);
  return layer.loaded;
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
    // option (standard bangs) would leave the previous weight applied.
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

  function restoreLayer(layer) {
    for (const { material, key, original } of layer.targets) material[key] = original;
    layer.texture?.dispose();
    layer.texture = null;
    layer.data = null;
    layer.colors = {};
  }

  async function paintLayer(name, source, colors) {
    let layer = painted.get(name);
    const before = layer?.colors ?? {};
    if (source.zones.every((zone) => colors[zone] === before[zone])) return;
    if (!layer) {
      layer = { colors: {}, data: null, texture: null, targets: collectTargets(name) };
      painted.set(name, layer);
    }
    const original = layer.targets[0]?.original;
    if (!original) return;
    if (source.zones.every((zone) => !colors[zone])) {
      restoreLayer(layer);
      return;
    }
    const { width, height, mask, pixels } = await cachedPixels(source, original);
    if (disposed) return;
    const fresh = !layer.texture;
    if (fresh) {
      layer.data = new ImageData(new Uint8ClampedArray(pixels), width, height);
      // clone は画像の入れ物を元のテクスチャと共有するため、分ける
      layer.texture = original.clone();
      layer.texture.source = new THREE.Source(layer.data);
    }
    const { base, target, changed } = customizationPalette(definition.zones, colors, layer.colors);
    recolorPixels(layer.data.data, pixels, mask, base, target, changed);
    layer.texture.needsUpdate = true;
    layer.colors = { ...colors };
    if (fresh) for (const { material, key } of layer.targets) material[key] = layer.texture;
  }

  async function paint() {
    while (!disposed && shown !== value) {
      const next = value;
      for (const [name, source] of definition.layers) {
        if (disposed) return;
        await paintLayer(name, source, next.colors);
      }
      shown = next;
      // Texture decoding can finish after the input frame has been rendered.
      if (!disposed) invalidate();
    }
  }

  // Generated hairstyle morphs live on a clone of the Hair geometry, so a
  // shared geometry does not carry them into other avatars.
  const hair = findNode('Hair');
  const originalGeometry = hair?.geometry;
  if (hair?.isMesh && !hair.morphTargetDictionary?.bangs_parallel) {
    hair.geometry = originalGeometry.clone();
    const position = hair.geometry.attributes.position;
    const deltas = hairstyleDeltas(position.array, hair.geometry.attributes.normal?.array);
    hair.geometry.morphAttributes.position = [
      ...(hair.geometry.morphAttributes.position ?? []),
      ...deltas.map((delta) => new THREE.BufferAttribute(delta.position, 3))
    ];
    hair.geometry.morphAttributes.normal = [
      ...(hair.geometry.morphAttributes.normal ?? []),
      ...deltas.map((delta) => new THREE.BufferAttribute(delta.normal, 3))
    ];
    hair.geometry.morphTargetsRelative = true;
    hair.updateMorphTargets();
    HAIRSTYLE_MORPHS.forEach((name, i) => {
      hair.morphTargetDictionary[name] = hair.morphTargetInfluences.length - HAIRSTYLE_MORPHS.length + i;
    });
    // The material program may already be compiled without morphs.
    for (const material of materialsOf(hair)) material.needsUpdate = true;
  }
  // Blunt bangs are a separate mesh clipped from the original fringe.
  // It is only created while the style is selected, so the standard
  // hairstyle never carries it.
  let bangs = null;
  const applyBangs = (next) => {
    const wanted = (next.choices.hair ?? 'standardHair') === 'parallelHair' &&
      hair?.isMesh && definition.choices.some((choice) => choice.id === 'hair');
    if (wanted && !bangs) {
      const geometry = originalGeometry;
      const attributes = {};
      for (const [name, attribute] of Object.entries(geometry.attributes))
        attributes[name] = { array: attribute.array, itemSize: attribute.itemSize };
      const cut = cutBangsGeometry(
        geometry.attributes.position.array, geometry.index.array, attributes);
      const bangsGeometry = new THREE.BufferGeometry();
      for (const [name, { array, itemSize }] of Object.entries(cut.attributes))
        bangsGeometry.setAttribute(name, new THREE.BufferAttribute(
          name === 'skinIndex' ? new Uint16Array(array) : array, itemSize));
      bangsGeometry.setIndex(new THREE.BufferAttribute(cut.index, 1));
      bangs = new THREE.SkinnedMesh(bangsGeometry, hair.material);
      bangs.name = 'Bangs';
      bangs.frustumCulled = false;
      if (hair.isSkinnedMesh) bangs.bind(hair.skeleton, hair.bindMatrix);
      hair.parent?.add(bangs);
    } else if (!wanted && bangs) {
      bangs.parent?.remove(bangs);
      bangs.geometry.dispose();
      bangs = null;
    }
  };
  applyShape(value);
  applyBangs(value);
  return {
    get value() {
      return value;
    },
    // 形はすぐに、色は塗り直しが終わりしだい反映する。塗り直しの間に変わった設定は、最後のものだけを反映する
    set(next) {
      value = cleanCustomValue(definition, next);
      applyShape(value);
      applyBangs(value);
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
      if (hair?.morphTargetDictionary?.bangs_parallel !== undefined)
        hair.morphTargetInfluences[hair.morphTargetDictionary.bangs_parallel] = 0;
      if (bangs) {
        bangs.parent?.remove(bangs);
        bangs.geometry.dispose();
      }
      if (hair && originalGeometry && hair.geometry !== originalGeometry) {
        hair.geometry.dispose();
        hair.geometry = originalGeometry;
        hair.updateMorphTargets();
      }
      for (const layer of painted.values()) restoreLayer(layer);
      for (const material of owned) material.dispose();
    }
  };
}
