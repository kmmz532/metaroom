import { SURPRISED, surprisedExpression } from './surprise.js';
import { cleanCustomValue, customizationMorphs, visibleNodes, wornZones } from '../../avatar/appearance-model.js';

export const hideShape = (node) => `Hide ${node}`;

// 書き出す衣装の範囲。worn: 着ているものだけ / all: すべて / { 選択肢の id: [含める項目の id] }
export const WARDROBE = Object.freeze({ worn: 'worn', all: 'all' });

// 表情とまばたきに使うため、書き出しから外せない部位
export const REQUIRED_PARTS = Object.freeze(['face', 'lens']);

const supportedChoices = new Set(['top', 'bottom', 'eyes', 'hair', 'backHair', 'hairTieL', 'hairTieR', 'glasses']);

// Colour zones live inside shared material textures, split by a mask image
// (red channel = zone index + 1, green = mixed zone, blue = mix ratio).
// The exported texture has the current colours and paint and is shown with
// MToon. Only the optional colour menu needs the mask: the Unity side then
// repaints each zone from its initial colour to a material colour, which a
// radial menu parameter per zone rotates in VRChat. Expression parameters
// have a 256-bit budget: int/float cost 8 bits, bool 1. Zones worn at
// export time get a parameter first; the rest follow in definition order
// until the budget runs out. Zones without a parameter keep their initial
// colour as a constant material colour.
const PARAMETER_BUDGET_BITS = 256;

function materialZones(definition) {
  if (definition.layers instanceof Map)
    return [...definition.layers.entries()].map(([name, { zones }]) => ({ name, zones }));
  return Object.entries(definition.masks ?? {}).map(([name, { zones }]) => ({ name, zones }));
}

function colorPlan(definition, initial, label, usedBits, dropped) {
  const zones = definition.zones ?? [];
  const absent = ({ nodes }) => nodes?.length > 0 && nodes.every((node) => dropped.has(node));
  const materialsOf = new Map(zones.map(({ id }) => [id, []]));
  const materials = materialZones(definition).map(({ name, zones: ids }) => ({
    name,
    zones: ids.flatMap((id) => {
      const index = zones.findIndex((zone) => zone.id === id);
      if (index < 0) return [];
      materialsOf.get(id)?.push(name);
      return [{ id, index: index + 1, color: initial.colors[id] ?? zones[index].color }];
    })
  })).filter(({ zones: list }) => list.length);
  const worn = new Set(wornZones(definition, initial).map(({ id }) => id));
  const capacity = Math.max(0, Math.floor((PARAMETER_BUDGET_BITS - usedBits) / 8));
  const ordered = zones.filter((zone) => !absent(zone)).sort((a, b) => Number(worn.has(b.id)) - Number(worn.has(a.id)));
  const selected = new Set(ordered.slice(0, capacity).map(({ id }) => id));
  const colors = zones.flatMap((zone, i) => selected.has(zone.id) && materialsOf.get(zone.id)?.length ? [{
    name: 'MetaRoom/Color/' + zone.id, id: zone.id, label: label('zone', zone),
    index: i + 1, color: initial.colors[zone.id] ?? zone.color,
    materials: materialsOf.get(zone.id)
  }] : []);
  return { colors, materials };
}

// Keep pathological dependency groups from producing an unbounded Animator
// state machine. This is an exporter safety limit, not a VRChat SDK limit.
const MAX_STATES_PER_LAYER = 256;

function combinations(parameters) {
  const count = parameters.reduce((total, parameter) => total * parameter.items.length, 1);
  if (count > MAX_STATES_PER_LAYER)
    throw new RangeError(
      `Avatar appearance layer needs ${count} Animator states; the exporter limit is ${MAX_STATES_PER_LAYER}. Reduce the number of controls that affect the same parts.`
    );
  return parameters.reduce((rows, parameter) =>
    rows.flatMap((row) => parameter.items.map((_, i) => [...row, i])), [[]]);
}

// Quest (Android) avatars may only use VRChat's mobile shaders, so the
// mask/zone-colour shader and the radial colour menu cannot run there.
// The Quest plan bakes the current colours and keeps the choices and parts.
// The parameter list itself stays identical to the PC plan, in the same
// order, because VRChat syncs cross-platform parameters by list position
// and type, not by name; dropping entries would misalign every toggle
// after them for PC viewers.
export function createVrcPlan(definition, value, label, { quest = false, reservedBits = 0, dropped = new Set(), colorMenu = true } = {}) {
  definition = { ...definition, choices: definition.choices.filter(({ id }) => supportedChoices.has(id)) };
  const initial = cleanCustomValue(definition, value);
  // A choice with a single option has nothing to switch, so it gets no parameter.
  const choices = definition.choices.map((choice) => choice.options.length < 2 ? null : ({
    name: 'MetaRoom/Choice/' + choice.id, id: choice.id, label: label('choice', choice),
    items: choice.options.map((option) => ({ id: option.id, label: label('option', option) })),
    initial: choice.options.findIndex(({ id }) => id === (initial.choices[choice.id] ?? choice.value))
  }));
  const toggles = definition.toggles.map((toggle) => toggle.removed || !toggle.nodes.length ? null : ({
    name: 'MetaRoom/Part/' + toggle.id, id: toggle.id, label: label('toggle', toggle), toggle: true,
    items: [{ id: 'off' }, { id: 'on' }], initial: Number(!initial.hidden.includes(toggle.id))
  }));
  const groups = new Map();
  const groupFor = (parameters) => {
    const key = parameters.map(({ name }) => name).join('|');
    if (!groups.has(key)) groups.set(key, { parameters, nodes: [], shapes: [] });
    return groups.get(key);
  };
  for (const node of visibleNodes(definition, initial).keys()) {
    const upstream = new Set(definition.choices.flatMap(({ options }) =>
      options.filter(({ covers }) => covers?.includes(node)).flatMap(({ nodes = [] }) => nodes)
    ));
    const parents = definition.choices.flatMap(({ options }, i) => options.some(({ nodes = [], covers = [] }) =>
      covers.includes(node) || nodes.some((name) => name === node || upstream.has(name))) ? [choices[i]] : []).filter(Boolean);
    const switches = definition.toggles.flatMap(({ nodes, covers = [] }, i) =>
      [...nodes, ...covers].some((name) => name === node || upstream.has(name)) ? [toggles[i]] : []).filter(Boolean);
    groupFor([...parents, ...switches]).nodes.push(node);
  }
  const shapes = new Set(definition.choices.flatMap(({ options }) =>
    options.flatMap(({ morphs }) => Object.keys(morphs ?? {}))
  ));
  for (const shape of shapes) {
    groupFor(definition.choices.flatMap(({ options }, i) =>
      options.some(({ morphs }) => Object.hasOwn(morphs ?? {}, shape)) ? [choices[i]] : []).filter(Boolean)).shapes.push(shape);
  }
  const layers = [...groups.values()].filter(({ parameters }) => parameters.length).map(({ parameters, nodes, shapes }) => ({
    names: parameters.map(({ name }) => name), nodes, shapes,
    states: combinations(parameters).map((values) => {
      const settings = { ...initial, choices: { ...initial.choices }, hidden: [...initial.hidden] };
      for (const [i, parameter] of parameters.entries()) {
        if (parameter.toggle) {
          settings.hidden = settings.hidden.filter((id) => id !== parameter.id);
          if (!values[i]) settings.hidden.push(parameter.id);
        } else settings.choices[parameter.id] = parameter.items[values[i]].id;
      }
      const visibility = visibleNodes(definition, settings);
      const morphs = customizationMorphs(definition, settings.choices);
      return {
        values, active: nodes.map((node) => visibility.get(node) ?? true),
        weights: shapes.map((shape) => morphs[shape] ?? 0),
        initial: values.every((value, i) => value === parameters[i].initial)
      };
    })
  }));
  const parameters = [...choices, ...toggles].filter(Boolean);
  const usedBits = parameters.reduce((sum, { toggle }) => sum + (toggle ? 1 : 8), 0) + reservedBits;
  if (usedBits > PARAMETER_BUDGET_BITS)
    throw new RangeError(
      `Avatar appearance controls need ${usedBits} expression-parameter bits; VRChat allows ${PARAMETER_BUDGET_BITS}.`
    );
  const { colors: menuColors, materials } = colorPlan(definition, initial, label, usedBits, dropped);
  // Without the menu the zones keep their initial colour as a constant material colour.
  const colors = colorMenu ? menuColors : [];
  if (quest) return { quest: true, parameters, layers, colors, materials: [] };
  return { parameters, layers, colors, materials };
}


// VRM 0.x expression inventory. Keep preset identity separate from the
// display name: Unknown clips are custom expressions and may share neither
// names nor bindings. The Unity importer remains the authority for actual
// Renderer paths and BlendShape indices.
export function createVrcFacePlan(model) {
  const groups = model?.extensions?.VRM?.blendShapeMaster?.blendShapeGroups ?? [];
  const seen = new Set();
  const expressions = groups.map((group, index) => {
    const preset = String(group.presetName ?? 'unknown').toLowerCase();
    const name = String(group.name ?? '').trim();
    if (!name) throw new Error(`VRM expression ${index} has no name`);
    const key = preset === 'unknown' ? `custom:${name}` : `preset:${preset}`;
    if (seen.has(key)) throw new Error(`Duplicate VRM expression: ${key}`);
    seen.add(key);
    return {
      id: preset === 'unknown' ? `custom:${name}` : preset,
      name,
      preset,
      custom: preset === 'unknown',
      bindCount: (group.binds ?? []).length,
      materialValueCount: (group.materialValues ?? []).length
    };
  });
  const surprised = surprisedExpression(model, expressions);
  if (surprised) expressions.push(surprised);
  return { expressions };
}

// Report what this exporter actually configures, not what a VRM format could
// theoretically represent. Five VRM vowel presets are not the 15 Oculus
// visemes, and the current exporter deliberately does not enable OSC/UE full
// tracking keys.
export function summarizeVrcFaceCapabilities(facePlan) {
  const presets = new Set((facePlan?.expressions ?? [])
    .filter(({ bindCount }) => bindCount > 0)
    .map(({ preset }) => preset));
  const vowels = ['a', 'i', 'u', 'e', 'o'].filter((preset) => presets.has(preset));
  return {
    vrmVowelPresets: vowels,
    lipSync: { requestedMode: 'jaw-flap-blendshape', blendShapeName: 'a' },
    visemes: { configured: 0, required: 15, mode: 'not-configured' },
    oscFaceTracking: { enabled: false, reason: 'Use All Tracking Keys is intentionally disabled.' },
    unifiedExpressions: {
      useAllTrackingKeys: false,
      candidateKeys: ['EyeClosedLeft', 'EyeClosedRight']
    },
    eyeLook: { mode: 'humanoid-bone-rotation', requiredBones: ['LeftEye', 'RightEye'] }
  };
}

// Menu names of the default avatars' expressions. Unlisted ones keep their VRM name.
const EXPRESSION_LABELS = Object.freeze({
  joy: '喜び / Joy',
  angry: '怒り / Angry',
  sorrow: '悲しみ / Sorrow',
  fun: '楽しみ / Fun',
  [SURPRISED]: '驚き / Surprised',
  'custom:eyeSmile': '笑い目 / Smiling eyes',
  'custom:eyeAngry': '怒り目 / Angry eyes',
  'custom:eyeJito': 'ジト目 / Half-closed eyes',
  'custom:eyeWide': '驚き目 / Wide eyes',
  'custom:browUp': '眉を上げる / Brows up',
  'custom:browDown': '眉を下げる / Brows down',
  'custom:browSad': '困り眉 / Sad brows',
  'custom:browAngry': '怒り眉 / Angry brows',
  'custom:mouthSmile': 'ほほえむ口 / Smile',
  'custom:mouthGrin': '笑う口 / Grin',
  'custom:mouthFrown': 'への字口 / Frown',
  'custom:mouthTriangle': '三角の口 / Triangle mouth',
  'custom:cheekPuff': 'ふくれっ面 / Puffed cheeks',
  'custom:blush': '赤面 / Blush',
  'custom:pale': '青ざめ / Pale',
  'custom:sweat': '冷や汗 / Sweat'
});

// Expressions that move one part of the face. Each gets its own control, so that
// they combine with each other and with a whole-face expression. A radial menu sets
// the strength; blush and pale change in steps on PC and are on or off on Quest.
const EFFECTS = '効果 / Effects';
const FACE_PARTS = Object.freeze([
  { group: '目 / Eyes', ids: ['eyeSmile', 'eyeAngry', 'eyeJito', 'eyeWide'] },
  { group: '眉 / Brows', ids: ['browUp', 'browDown', 'browSad', 'browAngry'] },
  { group: '口 / Mouth', ids: ['mouthSmile', 'mouthGrin', 'mouthFrown', 'mouthTriangle', 'cheekPuff'] },
  { group: EFFECTS, ids: ['blush', 'pale'], steps: true },
  { group: EFFECTS, ids: ['sweat'], toggle: true }
]);

// The appearance and colour controls come first. In the remaining bits, as many expressions
// as possible get an on/off control, and then a radial menu, starting with the effects.
// The others stay in the list of whole-face expressions.
function faceControlsOf(expressions, freeBits) {
  const available = new Set(expressions.map(({ id }) => id));
  const controls = FACE_PARTS.flatMap(({ group, ids, toggle = false, steps = false }) => ids.map((id) => `custom:${id}`)
    .filter((id) => available.has(id))
    .map((id) => ({ name: `MetaRoom/Face/${id.slice('custom:'.length)}`, label: EXPRESSION_LABELS[id], group, toggle, steps, expression: id })));
  const byPriority = [...controls].sort((a, b) => Number(b.group === EFFECTS) - Number(a.group === EFFECTS)).slice(0, freeBits);
  let free = freeBits - byPriority.length;
  for (const control of byPriority) {
    if (control.toggle) continue;
    if (free >= 7) free -= 7;
    else Object.assign(control, { toggle: true, steps: false });
  }
  return controls.filter((control) => byPriority.includes(control));
}

// VRChat's default Action layer plays its standing emotes from this built-in
// parameter (1-8, in this order). A custom Expressions Menu replaces the
// default one, so the emotes must be listed again to stay reachable.
const VRC_EMOTES = Object.freeze([
  { id: 'wave', label: '手を振る / Wave' },
  { id: 'clap', label: '拍手 / Clap' },
  { id: 'point', label: '指さし / Point' },
  { id: 'cheer', label: '応援 / Cheer' },
  { id: 'dance', label: 'ダンス / Dance' },
  { id: 'backflip', label: 'バク転 / Backflip' },
  { id: 'sadness', label: '落ち込む / Sadness' },
  { id: 'die', label: '倒れる / Die' }
].map((emote, i) => ({ ...emote, value: i + 1 })));

// 9-16 are VRChat's seated emotes, so MetaRoom's own emotes follow them. The
// Unity side adds them to a copy of the default Action controller.
const FIRST_METAROOM_EMOTE = 17;
const MAX_METAROOM_EMOTES = 255 - FIRST_METAROOM_EMOTE + 1;

function emoteParameter(vrcEmotes, emotes) {
  const own = emotes.map(({ id, label }, i) => ({ id, label, value: FIRST_METAROOM_EMOTE + i }));
  // Both sets have a wave and a clap, so VRChat's are marked when both are listed.
  const standard = own.length ? VRC_EMOTES.map((emote) => ({ ...emote, label: `${emote.label} (VRC)` })) : VRC_EMOTES;
  const items = [...own, ...(vrcEmotes ? standard : [])];
  return items.length ? { name: 'VRCEmote', label: 'エモート / Emotes', toggle: false, initial: 0, items } : null;
}

// What the export dialog can switch off. Everything is included by default.
export const FEATURES = Object.freeze({ expressionMenu: true, expressionParts: true, gestures: true, colors: false, vrcEmotes: true });

// VRChat hand gestures: 1 fist, 2 open hand, 3 point, 4 victory,
// 5 rock'n'roll, 6 hand gun, 7 thumbs up. 0 (neutral) has no expression.
const GESTURE_EXPRESSIONS = Object.freeze([
  { id: 'custom:cheekPuff', gesture: 1 },
  { id: SURPRISED, gesture: 2 },
  { id: 'custom:eyeJito', gesture: 3 },
  { id: 'joy', gesture: 4 },
  { id: 'fun', gesture: 5 },
  { id: 'angry', gesture: 6 },
  { id: 'sorrow', gesture: 7 }
]);

// This is a pure input resolver used by the exporter and its tests. A
// mapped right-hand gesture wins; otherwise the left hand is considered.
// Unmapped gestures and Neutral are deliberately treated as no expression.
export function createVrcGesturePlan(facePlan) {
  const available = new Set((facePlan?.expressions ?? []).map(({ id }) => id));
  return { mappings: GESTURE_EXPRESSIONS.filter(({ id }) => available.has(id)) };
}

export function resolveVrcGestureExpression(left, right, gesturePlan) {
  const byGesture = new Map((gesturePlan?.mappings ?? [])
    .map(({ id, gesture }) => [gesture, id]));
  return byGesture.get(right) ?? byGesture.get(left) ?? null;
}

function parseModel(sourceBytes) {
  const view = new DataView(sourceBytes);
  const jsonEnd = 20 + view.getUint32(12, true);
  return {
    model: JSON.parse(new TextDecoder().decode(new Uint8Array(sourceBytes, 20, jsonEnd - 20))),
    binary: new Uint8Array(sourceBytes, jsonEnd + 8)
  };
}

const base64 = (bytes) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x4000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  return btoa(binary);
};

// Mask images come from the runtime definition when available; the source
// definition only has bufferView numbers into the VRM binary.
async function maskImages(definition, sourceBytes, materials) {
  const wanted = new Set(materials.map(({ name }) => name));
  const masks = new Map();
  if (definition.layers instanceof Map) {
    for (const [name, layer] of definition.layers) {
      if (!wanted.has(name)) continue;
      const data = await layer.mask();
      masks.set(name, new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data));
    }
    return masks;
  }
  const { model, binary } = parseModel(sourceBytes);
  for (const [name, { view: index }] of Object.entries(definition.masks ?? {})) {
    if (!wanted.has(name)) continue;
    const { byteOffset = 0, byteLength } = model.bufferViews[index];
    masks.set(name, binary.subarray(byteOffset, byteOffset + byteLength));
  }
  return masks;
}

// Outfit definitions are shared between avatars, so one may name a mesh that
// this model does not have. Unity rejects unknown nodes; drop them here.
function withExistingNodes(definition, model) {
  const existing = new Set(model.nodes.filter(({ mesh }) => mesh !== undefined).map(({ name }) => name));
  const keep = (item) => {
    const result = { ...item };
    for (const key of ['nodes', 'covers'])
      if (item[key]) result[key] = item[key].filter((name) => existing.has(name));
    return result;
  };
  return {
    ...definition,
    choices: definition.choices.map((choice) => ({ ...choice, options: choice.options.map(keep) })),
    toggles: definition.toggles.map(keep)
  };
}

// 衣装の選択肢を、書き出すものだけに絞る。目の形などメッシュを持たない選択肢は、すべて残す
export function limitWardrobe(definition, value, include) {
  if (include === WARDROBE.all) return definition;
  const { choices } = cleanCustomValue(definition, value);
  const limited = definition.choices.map((choice) => {
    if (!choice.options.some(({ nodes }) => nodes?.length)) return choice;
    const worn = choices[choice.id] ?? choice.value;
    const wanted = include === WARDROBE.worn ? [] : include[choice.id] ?? [];
    return { ...choice, options: choice.options.filter(({ id }) => id === worn || wanted.includes(id)) };
  });
  // 外した衣装のメッシュは、表示を切り替える部位の対象からも外す
  const nodesOf = (list) => new Set(list.flatMap(({ options }) => options.flatMap(({ nodes = [] }) => nodes)));
  const kept = nodesOf(limited);
  const removed = new Set([...nodesOf(definition.choices)].filter((node) => !kept.has(node)));
  return { ...definition, choices: limited,
    toggles: definition.toggles.map((toggle) => ({ ...toggle, nodes: toggle.nodes.filter((node) => !removed.has(node)) })) };
}

// 書き出さない部位を、切り替えられない非表示の部位にする。どの選択でも見えなくなる衣装は、選択肢からも外す。
// parts は書き出す部位の id の一覧。省略したときは、すべて書き出す
export function limitParts(definition, value, parts) {
  const removed = new Set(parts ? definition.toggles.map(({ id }) => id)
    .filter((id) => !parts.includes(id) && !REQUIRED_PARTS.includes(id)) : []);
  if (!removed.size) return { definition, value };
  const { choices } = cleanCustomValue(definition, value);
  const gone = new Set(definition.toggles.flatMap(({ id, nodes }) => removed.has(id) ? nodes : []));
  return {
    value: { ...value, hidden: [...new Set([...value?.hidden ?? [], ...removed])] },
    definition: {
      ...definition,
      toggles: definition.toggles.map((toggle) => removed.has(toggle.id) ? { ...toggle, removed: true } : toggle),
      choices: definition.choices.map((choice) => {
        const nodes = choice.options.flatMap(({ nodes: list = [] }) => list);
        if (!nodes.length || !nodes.every((node) => gone.has(node))) return choice;
        return { ...choice, options: choice.options.filter(({ id }) => id === (choices[choice.id] ?? choice.value)) };
      })
    }
  };
}

// 書き出す範囲でどう操作しても見えないメッシュと、表示が切り替わるメッシュを調べる
function meshUsage(full, limited, value, label) {
  const plan = createVrcPlan(limited, value, label);
  const initial = cleanCustomValue(limited, value);
  const visible = visibleNodes(limited, initial);
  const states = new Map();
  for (const { nodes, states: rows } of plan.layers)
    for (const [i, node] of nodes.entries()) states.set(node, new Set(rows.map(({ active }) => active[i])));
  const dropped = new Set();
  const switched = new Set();
  for (const node of visibleNodes(full, initial).keys()) {
    const seen = states.get(node) ?? new Set([visible.get(node) ?? false]);
    if (!seen.has(true)) dropped.add(node);
    else if (seen.has(false)) switched.add(node);
  }
  const animated = new Set(plan.layers.flatMap(({ shapes }) => shapes));
  return { dropped, switched, keep: animated,
    bake: Object.fromEntries(Object.entries(customizationMorphs(limited, initial.choices)).filter(([shape]) => !animated.has(shape))) };
}

// メッシュをまとめるため、表示の切り替えは畳むモーフの強さで表す
function layersWithShapes(layers, switched) {
  return layers.map(({ names, nodes, shapes, states }) => {
    const hidden = nodes.map((node, i) => ({ node, i })).filter(({ node }) => switched.has(node));
    return {
      names, nodes: [], shapes: [...shapes, ...hidden.map(({ node }) => hideShape(node))],
      states: states.map((state) => ({ ...state, active: [],
        weights: [...state.weights, ...hidden.map(({ i }) => state.active[i] ? 0 : 1)] }))
    };
  }).filter(({ shapes }) => shapes.length);
}

// dryRun: モデルを作らずに、操作の一覧と性能の見込みだけを返す
export async function createVrcInput({ source, value, definition, name, label, encodeTexture, images, quest = false, include = WARDROBE.worn, parts, features, emotes = [], dryRun = false }) {
  const { expressionMenu, expressionParts, gestures, colors: colorMenu, vrcEmotes } = { ...FEATURES, ...features };
  const ownEmotes = emotes.slice(0, MAX_METAROOM_EMOTES).map((emote, i) => ({ ...emote, id: `metaroom-${i + 1}` }));
  const { exportCustomizedVrm } = await import('../avatar-customize/vrm-export.js');
  // Read the VRM face inventory before planning appearance parameters so
  // its manual-expression selector and the emotes can reserve their sync budget.
  const sourceBytes = await source.arrayBuffer();
  const sourceModel = parseModel(sourceBytes).model;
  const full = withExistingNodes(definition, sourceModel);
  ({ definition, value } = limitParts(limitWardrobe(full, value, include), value, parts));
  const usage = meshUsage(full, definition, value, label);
  const facePlan = createVrcFacePlan(sourceModel);
  const manualExpressions = facePlan.expressions.filter(({ custom, preset, bindCount, materialValueCount }) =>
    (bindCount > 0 || materialValueCount > 0) && (custom || ['joy', 'angry', 'sorrow', 'fun'].includes(preset)));
  const emoteMenu = emoteParameter(vrcEmotes, ownEmotes);
  const faceMenu = expressionMenu && manualExpressions.length > 0;
  const plan = createVrcPlan(definition, value, label, {
    quest, colorMenu, reservedBits: (faceMenu ? 8 : 0) + (emoteMenu ? 8 : 0), dropped: usage.dropped
  });
  // Materials that only dropped meshes use are not in the exported VRM.
  const vrmMaterials = sourceModel.extensions?.VRM?.materialProperties ?? [];
  const usedMaterials = new Set(sourceModel.nodes.filter(({ mesh, name: node }) => mesh !== undefined && !usage.dropped.has(node))
    .flatMap(({ mesh }) => sourceModel.meshes[mesh].primitives.map(({ material }) => vrmMaterials[material]?.name)));
  plan.materials = plan.materials.filter(({ name: material }) => usedMaterials.has(material));
  for (const color of plan.colors) color.materials = color.materials.filter((material) => usedMaterials.has(material));
  plan.colors = plan.colors.filter(({ materials }) => materials.length);
  const usedBits = [...plan.parameters, ...plan.colors.map(() => ({ toggle: false }))]
    .reduce((sum, { toggle }) => sum + (toggle ? 1 : 8), (faceMenu ? 8 : 0) + (emoteMenu ? 8 : 0));
  const faceControls = faceMenu && expressionParts ? faceControlsOf(manualExpressions, PARAMETER_BUDGET_BITS - usedBits) : [];
  if (faceMenu) {
    const separate = new Set(faceControls.map(({ expression }) => expression));
    plan.parameters.push({
      name: 'MetaRoom/Face/Manual', label: '表情 / Expressions', toggle: false, initial: 0,
      items: manualExpressions.filter(({ id }) => !separate.has(id))
        .map((expression) => ({ id: expression.id, label: EXPRESSION_LABELS[expression.id] ?? expression.name }))
    });
  }
  if (emoteMenu) plan.parameters.push(emoteMenu);
  plan.faceControls = faceControls;
  const zoned = new Set(plan.materials.map(({ name: material }) => material));
  // Without the colour menu every material stays MToon.
  if (!colorMenu) plan.materials = [];
  // Bake the current colours and paint and keep the included variants switchable.
  const model = await exportCustomizedVrm(sourceBytes, value, { preserveChoices: true,
    encodeTexture: dryRun ? async (image) => image : encodeTexture });
  const bytes = await model.arrayBuffer();
  let result;
  if (quest) {
    // Merge, reduce and re-atlas the baked model to fit the mobile Medium rank.
    const { optimizeForQuest } = await import('./quest-model.js');
    result = await optimizeForQuest(bytes, { ...usage, images, dryRun });
  } else {
    const masks = await maskImages(definition, sourceBytes, plan.materials);
    for (const { name: material } of plan.materials)
      if (!masks.get(material)) throw new Error(`Colour mask is missing for material ${material}`);
    // Drop unused outfits and merge the rest to fit the PC Good rank.
    const { optimizeForPc } = await import('./pc-model.js');
    result = await optimizeForPc(bytes, { ...usage, zoned, masks, images, dryRun });
    if (!dryRun) for (const material of plan.materials) material.mask = base64(masks.get(material.name));
  }
  plan.layers = layersWithShapes(plan.layers, usage.switched);
  const { vrm, stats, ...springs } = result;
  if (dryRun) return { ...plan, stats };
  const exported = new Uint8Array(await vrm.arrayBuffer());
  // Unity/UniVRM may rename imported materials (for example, "Model 75"), so
  // names are not a stable cross-tool identifier. Carry the material slot.
  const slots = parseModel(exported.buffer).model.extensions.VRM.materialProperties;
  for (const material of plan.materials) {
    material.materialIndex = slots.findIndex(({ name: slot }) => slot === material.name);
    if (material.materialIndex < 0) throw new Error(`VRM material slot is missing for colour mask ${material.name}`);
  }
  const gesturePlan = gestures ? createVrcGesturePlan(facePlan) : { mappings: [] };
  const { bakeEmotes } = await import('./emotes.js');
  // Additive metadata: version remains 2; older Unity tools ignore these optional fields.
  return {
    version: 2, name, vrm: base64(exported), stats,
    ...plan, ...springs, facePlan, gesturePlan, ...bakeEmotes(sourceModel, ownEmotes),
    faceCapabilities: summarizeVrcFaceCapabilities(facePlan)
  };
}
