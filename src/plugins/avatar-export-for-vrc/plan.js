import { cleanCustomValue, customizationMorphs, visibleNodes, wornZones } from '../avatar-customize/model.js';
import { hairstyleChoice, PARALLEL_HAIR_NODE } from '../avatar-customize/hairstyle.js';

const supportedChoices = new Set(['top', 'bottom', 'eyes', 'hair']);

// The generated bangs choice carries no nodes at runtime (geometry is
// swapped on the Hair node), but the exported VRM keeps both styles as
// separate meshes, so the plan maps each option to its node. The hair
// part toggle must hide both meshes, not just the standard one.
function withHairstyle(definition) {
  const choices = definition.choices.filter(({ id }) => supportedChoices.has(id));
  const isDefault = ['top', 'bottom', 'eyes'].every((id) =>
    definition.choices.some((choice) => choice.id === id));
  const existing = choices.find(({ id }) => id === 'hair');
  if (!isDefault && !existing) return { ...definition, choices };
  if (existing?.options.some(({ nodes }) => nodes?.length))
    return { ...definition, choices };
  const generated = hairstyleChoice();
  const hair = {
    ...generated,
    options: generated.options.map((option) => ({
      ...option,
      nodes: [option.id === 'parallelHair' ? PARALLEL_HAIR_NODE : 'Hair']
    }))
  };
  return {
    ...definition,
    choices: existing ? choices.map((choice) => (choice.id === 'hair' ? hair : choice)) : [...choices, hair],
    toggles: definition.toggles.map((toggle) => toggle.id === 'hair' && !toggle.nodes.includes(PARALLEL_HAIR_NODE)
      ? { ...toggle, nodes: [...toggle.nodes, PARALLEL_HAIR_NODE] }
      : toggle)
  };
}

// Colour zones live inside shared material textures, split by a mask image
// (red channel = zone index + 1, green = mixed zone, blue = mix ratio).
// The exported texture is baked neutral (white zones, shade only) and the
// Unity side multiplies each zone by a material colour, so a radial menu
// parameter per zone can rotate its hue in VRChat. Expression parameters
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

function colorPlan(definition, initial, label, usedBits) {
  const zones = definition.zones ?? [];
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
  const ordered = [...zones].sort((a, b) => Number(worn.has(b.id)) - Number(worn.has(a.id)));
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
// mask/zone-colour shader and the radial colour menu cannot run there,
// and the wardrobe variants alone exceed the mobile triangle, mesh and
// material budgets many times over. The Quest plan therefore bakes the
// current appearance at export time: no FX layers, no menu controls.
// The parameter list itself stays identical to the PC plan, in the same
// order, because VRChat syncs cross-platform parameters by list position
// and type, not by name; dropping entries would misalign every toggle
// after them for PC viewers.
export function createVrcPlan(definition, value, label, { quest = false, reservedBits = 0 } = {}) {
  definition = withHairstyle(definition);
  const initial = cleanCustomValue(definition, value);
  const choices = definition.choices.map((choice) => ({
    name: 'MetaRoom/Choice/' + choice.id, id: choice.id, label: label('choice', choice),
    items: choice.options.map((option) => ({ id: option.id, label: label('option', option) })),
    initial: choice.options.findIndex(({ id }) => id === (initial.choices[choice.id] ?? choice.value))
  }));
  const toggles = definition.toggles.map((toggle) => ({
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
      covers.includes(node) || nodes.some((name) => name === node || upstream.has(name))) ? [choices[i]] : []);
    const switches = definition.toggles.flatMap(({ nodes, covers = [] }, i) =>
      [...nodes, ...covers].some((name) => name === node || upstream.has(name)) ? [toggles[i]] : []);
    groupFor([...parents, ...switches]).nodes.push(node);
  }
  const shapes = new Set(definition.choices.flatMap(({ options }) =>
    options.flatMap(({ morphs }) => Object.keys(morphs ?? {}))
  ));
  for (const shape of shapes) {
    groupFor(definition.choices.flatMap(({ options }, i) =>
      options.some(({ morphs }) => Object.hasOwn(morphs ?? {}, shape)) ? [choices[i]] : [])).shapes.push(shape);
  }
  const layers = [...groups.values()].map(({ parameters, nodes, shapes }) => ({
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
  const usedBits = choices.length * 8 + toggles.length + reservedBits;
  if (usedBits > PARAMETER_BUDGET_BITS)
    throw new RangeError(
      `Avatar appearance controls need ${usedBits} expression-parameter bits; VRChat allows ${PARAMETER_BUDGET_BITS}.`
    );
  const { colors, materials } = colorPlan(definition, initial, label, usedBits);
  if (quest) return { quest: true, parameters: [...choices, ...toggles], layers: [], colors, materials: [] };
  return { parameters: [...choices, ...toggles], layers, colors, materials };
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

const GESTURE_EXPRESSION_PRESETS = Object.freeze([
  { preset: 'joy', gesture: 4 },
  { preset: 'angry', gesture: 6 },
  { preset: 'sorrow', gesture: 7 },
  { preset: 'fun', gesture: 5 }
]);

// This is a pure input resolver used by the exporter and its tests. A
// mapped right-hand gesture wins; otherwise the left hand is considered.
// Unmapped gestures and Neutral are deliberately treated as no expression.
export function createVrcGesturePlan(facePlan, { customExpression = null } = {}) {
  const available = new Set((facePlan?.expressions ?? [])
    .filter(({ custom }) => !custom).map(({ preset }) => preset));
  const mappings = GESTURE_EXPRESSION_PRESETS.flatMap(({ preset, gesture }) =>
    available.has(preset) ? [{ preset, gesture }] : []);
  if (customExpression && (facePlan?.expressions ?? []).some(({ id, custom }) =>
    custom && id === customExpression))
    mappings.push({ id: customExpression, gesture: 3 });
  return { mappings };
}

export function resolveVrcGestureExpression(left, right, gesturePlan) {
  const byGesture = new Map((gesturePlan?.mappings ?? [])
    .map(({ id, preset, gesture }) => [gesture, id ?? preset]));
  return byGesture.get(right) ?? byGesture.get(left) ?? null;
}

// VRM spring bones (secondaryAnimation) become VRChat PhysBones. The two
// solvers differ, so the mapping is an approximation, not an equivalence:
// stiffiness (a force, roughly 0-4) maps to pull, dragForce (0-1 damping)
// maps to momentum (inertia kept) and stiffness (orientation kept),
// gravityPower maps to gravity along the vertical component of gravityDir
// (horizontal gravity has no PhysBone equivalent and is dropped), and
// hitRadius is the collision radius. One PhysBone per spring root bone;
// collider spheres are copied as-is, deduplicated across groups. A root
// with no children (a single bone) needs an endpoint for PhysBone to
// simulate it, so it gets the VRM 0.x virtual tail: 7 cm along the
// direction from its parent.
const clamp01 = (value) => Math.min(1, Math.max(0, value));

export function springBonePlan(model) {
  const secondary = model?.extensions?.VRM?.secondaryAnimation;
  const nodes = model?.nodes ?? [];
  if (!secondary?.boneGroups?.length) return { physBones: [], physBoneColliders: [] };
  const nameOf = (index, what) => {
    const name = nodes[index]?.name;
    if (!name) throw new Error(`Spring bone ${what} node ${index} has no name`);
    return name;
  };
  const colliders = [];
  const colliderIndex = new Map();
  const groups = (secondary.colliderGroups ?? []).map((group) =>
    (group.colliders ?? []).map((collider) => {
      const entry = {
        node: nameOf(group.node, 'collider'),
        position: [collider.offset?.x ?? 0, collider.offset?.y ?? 0, collider.offset?.z ?? 0],
        radius: collider.radius ?? 0
      };
      const key = JSON.stringify(entry);
      if (!colliderIndex.has(key)) {
        colliderIndex.set(key, colliders.length);
        colliders.push(entry);
      }
      return colliderIndex.get(key);
    }));
  const physBones = [];
  for (const group of secondary.boneGroups) {
    const stiffiness = Math.max(0, group.stiffiness ?? 1);
    const drag = clamp01(group.dragForce ?? 0.4);
    const dir = group.gravityDir ?? { x: 0, y: -1, z: 0 };
    const length = Math.hypot(dir.x ?? 0, dir.y ?? 0, dir.z ?? 0) || 1;
    const forces = {
      pull: stiffiness / (stiffiness + 6),
      momentum: (1 - drag) * 0.9,
      stiffness: drag * 0.5,
      gravity: clamp01(group.gravityPower ?? 0) * (-(dir.y ?? 0) / length),
      gravityFalloff: 0.5,
      radius: group.hitRadius ?? 0
    };
    const assigned = [...new Set((group.colliderGroups ?? []).flatMap((index) => {
      if (!groups[index]) throw new Error(`Spring bone collider group ${index} is missing`);
      return groups[index];
    }))];
    for (const bone of group.bones ?? []) {
      const node = nodes[bone];
      const entry = { root: nameOf(bone, 'root'), ...forces, colliders: assigned };
      if (!node.children?.length) {
        const [x = 0, y = 0, z = 0] = node.translation ?? [];
        const distance = Math.hypot(x, y, z);
        entry.endpoint = distance > 0
          ? [x / distance * 0.07, y / distance * 0.07, z / distance * 0.07]
          : [0, 0.07, 0];
      }
      physBones.push(entry);
    }
  }
  return { physBones, physBoneColliders: colliders };
}

// Quest PhysBones: mobile hard caps are 8 components, 64 affected
// transforms, 16 colliders and 64 collision checks; exceeding any cap
// removes every PhysBone on the avatar. The PC conversion (one component
// per spring root, 29 components / 114 affected transforms / 37 colliders
// on Voxel/Shell) is far over. The Quest plan merges each spring group
// into one component on the roots' common parent, ignores every other
// subtree under that parent, truncates each chain after its first child
// (deeper bones follow rigidly), and drops colliders entirely, so hair
// and skirt can clip the body. That lands at 5 components and about 57
// affected transforms: inside the hard caps, still Poor rank for the
// transform count (Medium allows 32).
export function questSpringBonePlan(model) {
  const secondary = model?.extensions?.VRM?.secondaryAnimation;
  const nodes = model?.nodes ?? [];
  if (!secondary?.boneGroups?.length) return { physBones: [], physBoneColliders: [] };
  const parent = new Map();
  nodes.forEach((node, i) => (node.children ?? []).forEach((child) => parent.set(child, i)));
  const nameOf = (index, what) => {
    const name = nodes[index]?.name;
    if (!name) throw new Error(`Spring bone ${what} node ${index} has no name`);
    return name;
  };
  const physBones = secondary.boneGroups.map((group) => {
    const roots = group.bones ?? [];
    if (!roots.length) throw new Error('Spring bone group has no bones');
    const parents = new Set(roots.map((bone) => parent.get(bone)));
    if (parents.size !== 1 || parents.has(undefined))
      throw new Error('Spring bone roots do not share a parent; cannot merge for Quest');
    const [rootParent] = parents;
    const rootSet = new Set(roots);
    const ignore = (nodes[rootParent].children ?? [])
      .filter((child) => !rootSet.has(child))
      .map((child) => nameOf(child, 'ignored'));
    for (const bone of roots)
      for (const child of nodes[bone].children ?? [])
        for (const grandchild of nodes[child].children ?? [])
          ignore.push(nameOf(grandchild, 'ignored'));
    const stiffiness = Math.max(0, group.stiffiness ?? 1);
    const drag = clamp01(group.dragForce ?? 0.4);
    const dir = group.gravityDir ?? { x: 0, y: -1, z: 0 };
    const length = Math.hypot(dir.x ?? 0, dir.y ?? 0, dir.z ?? 0) || 1;
    const entry = {
      root: nameOf(rootParent, 'parent'),
      ignore,
      pull: stiffiness / (stiffiness + 6),
      momentum: (1 - drag) * 0.9,
      stiffness: drag * 0.5,
      gravity: clamp01(group.gravityPower ?? 0) * (-(dir.y ?? 0) / length),
      gravityFalloff: 0.5,
      radius: group.hitRadius ?? 0,
      colliders: []
    };
    if (roots.length === 1 && !nodes[roots[0]].children?.length) {
      const [x = 0, y = 0, z = 0] = nodes[roots[0]].translation ?? [];
      const distance = Math.hypot(x, y, z);
      entry.endpoint = distance > 0
        ? [x / distance * 0.07, y / distance * 0.07, z / distance * 0.07]
        : [0, 0.07, 0];
    }
    return entry;
  });
  return { physBones, physBoneColliders: [] };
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

export async function createVrcInput({ source, value, definition, name, label, encodeTexture, quest = false }) {
  const { exportCustomizedVrm } = await import('../avatar-customize/vrm-export.js');
  // Read the VRM face inventory before planning appearance parameters so
  // its manual-expression selector can reserve its 8-bit sync budget.
  const sourceBytes = await source.arrayBuffer();
  const sourceModel = parseModel(sourceBytes).model;
  const facePlan = createVrcFacePlan(sourceModel);
  const manualExpressions = facePlan.expressions.filter(({ custom, preset, bindCount, materialValueCount }) =>
    (bindCount > 0 || materialValueCount > 0) && (custom || ['joy', 'angry', 'sorrow', 'fun'].includes(preset)));
  const faceParameter = manualExpressions.length ? {
    name: 'MetaRoom/Face/Manual', label: '表情 / Expressions', toggle: false, initial: 0,
    items: manualExpressions.map((expression) => ({
      id: expression.id,
      label: ({ joy: '喜び / Joy', angry: '怒り / Angry', sorrow: '悲しみ / Sorrow', fun: '楽しみ / Fun' })[expression.preset]
        ?? expression.name
    }))
  } : null;
  const plan = createVrcPlan(definition, value, label, { quest, reservedBits: faceParameter ? 8 : 0 });
  if (faceParameter) plan.parameters.push(faceParameter);
  // Carry the original VRM material slot through the JSON. Unity/UniVRM may
  // rename imported materials (for example, "Model 75"), so names are not
  // a stable cross-tool identifier.
  const vrmMaterials = sourceModel.extensions?.VRM?.materialProperties ?? [];
  for (const material of plan.materials) {
    const materialIndex = vrmMaterials.findIndex(({ name }) => name === material.name);
    if (materialIndex < 0)
      throw new Error(`VRM material slot is missing for colour mask ${material.name}`);
    material.materialIndex = materialIndex;
  }
  // Bake every zone neutral (shade only); the Unity material colour per
  // zone restores the initial colour and the radial menu rotates it.
  // Quest bakes the current appearance (choices, toggles, colours and
  // paint) and drops the unused wardrobe meshes; PC keeps every variant
  // switchable and bakes zones neutral for the radial colour menu.
  const model = await exportCustomizedVrm(sourceBytes, value,
    { preserveChoices: !quest, neutralColors: !quest, encodeTexture });
  const masks = await maskImages(definition, sourceBytes, plan.materials);
  for (const material of plan.materials) {
    const mask = masks.get(material.name);
    if (!mask) throw new Error(`Colour mask is missing for material ${material.name}`);
    material.mask = base64(mask);
  }
  const gesturePlan = createVrcGesturePlan(facePlan);
  const springs = quest ? questSpringBonePlan(sourceModel) : springBonePlan(sourceModel);
  // Additive metadata: version remains 2; older Unity tools ignore these optional fields.
  return {
    version: 2, name, vrm: base64(new Uint8Array(await model.arrayBuffer())),
    ...plan, ...springs, facePlan, gesturePlan,
    faceCapabilities: summarizeVrcFaceCapabilities(facePlan)
  };
}
