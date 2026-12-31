import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createVrcFacePlan, createVrcGesturePlan, createVrcInput, createVrcPlan, resolveVrcGestureExpression, summarizeVrcFaceCapabilities } from '../../src/plugins/avatar-export-for-vrc/plan.js';
import { planSprings } from '../../src/plugins/avatar-export-for-vrc/model-parts.js';
import { RANK_LIMITS, rankOf } from '../../src/plugins/avatar-export-for-vrc/performance.js';
import { QUEST_LIMITS } from '../../src/plugins/avatar-export-for-vrc/quest-model.js';
import { cleanCustomValue, customizationMorphs, visibleNodes, wornZones } from '../../src/avatar/appearance-model.js';
import sharp from 'sharp';
import { encodeTexture, images, readModel } from './vrc-export-codec.mjs';

test('VRChat keeps front, back and side ties independent under one hair toggle', () => {
  const choices = ['hair', 'backHair', 'hairTieL', 'hairTieR'].map((id) => ({
    id, value: 'base', options: [
      { id: 'base', nodes: id.startsWith('hairTie') ? [] : [id + 'Standard'] },
      { id: 'custom', nodes: [id + 'Custom'] }
    ]
  }));
  const nodes = choices.flatMap(({ options }) => options.flatMap(({ nodes }) => nodes));
  const definition = { choices, toggles: [{ id: 'hair', nodes }], zones: [] };
  for (const quest of [false, true]) {
    const value = { choices: { hair: 'custom', hairTieR: 'custom' } };
    const plan = createVrcPlan(definition, value, (_, item) => item.id, { quest });
    assert.deepEqual(plan.parameters.map(({ initial }) => initial), [1, 0, 0, 1, 1]);
    assert.equal(plan.layers.length, 4);
    for (const layer of plan.layers) {
      assert.equal(layer.states.length, 4);
      for (const { values, active } of layer.states)
        assert.deepEqual(active, layer.nodes.map((node) => !!values[1] && node.endsWith(values[0] ? 'Custom' : 'Standard')));
    }
  }
});

test('VRChat exports optional glasses with an empty default and matching PC and Quest switches', () => {
  const definition = {
    choices: [{ id: 'glasses', value: 'none', options: [
      { id: 'none', nodes: [] }, { id: 'roundGlasses', nodes: ['Glasses'] }
    ] }],
    toggles: [], zones: []
  };
  for (const quest of [false, true]) {
    for (const [initial, choices] of [{}, { glasses: 'roundGlasses' }].entries()) {
      const plan = createVrcPlan(definition, { choices }, (_, item) => item.id, { quest });
      assert.equal(plan.parameters[0].name, 'MetaRoom/Choice/glasses');
      assert.equal(plan.parameters[0].initial, initial);
      assert.deepEqual(plan.layers[0].nodes, ['Glasses']);
      assert.deepEqual(plan.layers[0].states.map(({ active }) => active), [[false], [true]]);
    }
  }
});

test('VRChat plan matches the wardrobe and eye controls after switching and keeps alternate meshes', async () => {
  const bytes = await readFile(new URL('../avatars/voxel.vrm', import.meta.url));
  const model = readModel(bytes);
  const source = model.extras.customize;
  const value = { colors: { hair: '#ff0000' }, choices: { top: 'kimono', bottom: 'hakamaPants', eyes: 'narrower', hair: 'parallelHair' }, hidden: ['ears'] };
  const label = (_, item) => item.id;
  const plan = createVrcPlan(source, value, label);
  const parameters = new Map(plan.parameters.map((parameter) => [parameter.name, parameter]));
  const initial = new Map(plan.parameters.map((parameter) => [parameter.name, parameter.initial]));
  const definition = source;
  const expected = (settings) => ({
    visible: visibleNodes(definition, settings), morphs: customizationMorphs(definition, settings.choices)
  });
  function verify(values) {
    const settings = { choices: {}, hidden: [] };
    for (const [name, index] of values) {
      const parameter = parameters.get(name);
      if (parameter.toggle) {
        if (!index) settings.hidden.push(parameter.id);
      } else settings.choices[parameter.id] = parameter.items[index].id;
    }
    const { visible, morphs } = expected(settings);
    for (const layer of plan.layers) {
      const state = layer.states.find((row) => row.values.every((index, i) => values.get(layer.names[i]) === index));
      assert.deepEqual(state.active, layer.nodes.map((node) => visible.get(node)), layer.nodes.join(', '));
      assert.deepEqual(state.weights, layer.shapes.map((shape) => morphs[shape] ?? 0), layer.shapes.join(', '));
    }
  }
  verify(initial);
  // Try each supported combination of upper and lower clothing, eye shape, and toggles
  // that can change whether an outfit or its covered parts should be displayed.
  const dimensions = plan.parameters.filter(({ id, toggle }) => !toggle || ['jacket', 'shirt', 'bottom', 'shoes', 'legs', 'skin', 'socks', 'hair'].includes(id));
  // No layer mixes hair or glasses with clothing, so each group is walked on its own.
  const isHead = ({ id }) => ['hair', 'backHair', 'hairTieL', 'hairTieR', 'glasses'].includes(id);
  const groups = [dimensions.filter(isHead), dimensions.filter((parameter) => !isHead(parameter))];
  for (const { names } of plan.layers)
    assert.equal(new Set(names.map((name) => isHead(parameters.get(name)))).size, 1, names.join(', '));
  function walk(group, values, i) {
    const parameter = group[i];
    if (!parameter) return verify(values);
    for (const index of parameter.items.keys()) {
      values.set(parameter.name, index);
      walk(group, values, i + 1);
    }
  }
  for (const group of groups) walk(group, new Map(initial), 0);

  const bundle = await createVrcInput({ source: new Blob([bytes]), value, definition: source, name: 'Voxel', label, encodeTexture, images, include: 'all', features: { colors: true } });
  const exported = readModel(Buffer.from(bundle.vrm, 'base64'));
  // Unity/UniVRM uses generic "Model N" names when VRM 0.x glTF material
  // names are absent; the exporter must restore the canonical VRM names.
  for (const { name } of bundle.materials)
    assert.ok(exported.materials.some((material) => material.name === name),
      `exported VRM keeps customization material name: ${name}`);
  // Outfits are merged into two meshes; hide shapes switch them instead.
  assert.deepEqual(exported.nodes.filter(({ mesh }) => mesh !== undefined).map(({ name }) => name), ['Face', 'Body']);
  const shapesOf = (name) => exported.meshes[exported.nodes.find((node) => node.name === name).mesh].extras.targetNames;
  assert.ok(shapesOf('Face').includes('eyes_narrower') && shapesOf('Face').includes('blink'));
  for (const name of ['Jacket', 'Kimono', 'Maid Blouse', 'Hair Bangs', 'Hair Blunt'])
    assert.ok(shapesOf('Body').includes(`Hide ${name}`), name);
  assert.equal(bundle.layers.filter(({ states }) => states.filter(({ initial }) => initial).length !== 1).length, 0);
  // Every state hides exactly the meshes that the wardrobe plan hides.
  for (const layer of plan.layers) for (const [i, node] of layer.nodes.entries()) {
    if (!model.nodes.some(({ name }) => name === node)) continue; // shared definitions may name absent meshes
    const target = bundle.layers.find(({ shapes }) => shapes.includes(`Hide ${node}`));
    assert.ok(target, node);
    assert.deepEqual(target.names, layer.names);
    assert.deepEqual(target.states.map(({ weights }) => weights[target.shapes.indexOf(`Hide ${node}`)]),
      layer.states.map(({ active }) => active[i] ? 0 : 1), node);
  }
  const hairParameter = bundle.parameters.find(({ id }) => id === 'hair');
  assert.deepEqual(hairParameter.items.map(({ id }) => id), ['standardHair', 'parallelHair', 'bobHair', 'twinHair', 'mashHair', 'wolfHair']);
  assert.equal(hairParameter.initial, 1);
  // The standard style is the initial state when it is selected in MetaRoom.
  const standard = createVrcPlan(source, { choices: {} }, label);
  assert.equal(standard.parameters.find(({ id }) => id === 'hair').initial, 0);
  // Colour zones: one radial parameter per zone within the 256-bit budget,
  // initial colour from the MetaRoom value, mask per material, and the
  // exported texture painted with that colour.
  assert.equal(bundle.version, 2);
  assert.ok(bundle.facePlan.expressions.some(({ preset }) => preset === 'joy'));
  const manualFace = bundle.parameters.find(({ name }) => name === 'MetaRoom/Face/Manual');
  // The colours take most of the bits, so only a few expressions get an on/off control, the effects first.
  assert.deepEqual(bundle.faceControls.map(({ expression }) => expression),
    ['custom:eyeSmile', 'custom:eyeAngry', 'custom:blush', 'custom:pale', 'custom:sweat']);
  assert.ok(bundle.faceControls.every(({ toggle }) => toggle));
  const offered = [...manualFace.items.map(({ id }) => id), ...bundle.faceControls.map(({ expression }) => expression)];
  assert.equal(new Set(offered).size, 21);
  assert.equal(offered.length, 21, 'every expression is offered once');
  // The strength of the blush changes by opening thin layers one after another.
  const blushGroup = exported.extensions.VRM.blendShapeMaster.blendShapeGroups.find(({ name: group }) => group === 'blush');
  assert.equal(new Set(blushGroup.binds.map(({ mesh, index }) => exported.meshes[mesh].extras.targetNames[index])).size, 5);
  assert.ok(manualFace.items.every(({ label: text }) => / \/ /.test(text)), 'every expression has a readable menu name');
  // Every hand gesture except neutral shows an expression that the menu also offers.
  assert.deepEqual(bundle.gesturePlan.mappings.map(({ gesture }) => gesture), [1, 2, 3, 4, 5, 6, 7]);
  for (const { id } of bundle.gesturePlan.mappings)
    assert.ok(offered.includes(id), id);
  // VRChat's standing emotes are the built-in VRCEmote values 1-8.
  const emotes = bundle.parameters.find(({ name }) => name === 'VRCEmote');
  assert.deepEqual(emotes.items.map(({ id }) => id),
    ['wave', 'clap', 'point', 'cheer', 'dance', 'backflip', 'sadness', 'die']);
  const bits = [...bundle.parameters, ...bundle.faceControls].reduce((sum, parameter) => sum + (parameter.toggle ? 1 : 8), 0) + bundle.colors.length * 8;
  assert.ok(bits <= 256, `parameter budget ${bits}`);
  // The hairstyle, tie and glasses menus take bits from the budget, so the last zones that are not worn keep a fixed colour.
  assert.equal(source.zones.length, 24);
  assert.equal(bundle.colors.length, 20);
  const wornIds = wornZones(definition, cleanCustomValue(definition, value)).map(({ id }) => id);
  for (const id of wornIds) assert.ok(bundle.colors.some((color) => color.id === id), id);
  const hairColor = bundle.colors.find(({ id }) => id === 'hair');
  assert.equal(hairColor.color, '#ff0000');
  assert.equal(hairColor.index, 1);
  assert.deepEqual(hairColor.materials, ['hair', 'styledHair']);
  assert.equal(bundle.colors.find(({ id }) => id === 'skin').materials.length, 3);
  const hairMask = bundle.materials.find(({ name }) => name === 'hair');
  assert.ok(Buffer.from(hairMask.mask, 'base64').length > 0);
  assert.deepEqual(hairMask.zones.map(({ id }) => id), source.masks.hair.zones);
  assert.equal(hairMask.zones.find(({ id }) => id === 'hair').color, '#ff0000');
  const exportedBytes = Buffer.from(bundle.vrm, 'base64');
  const hairMaterial = exported.materials.find(({ name }) => name === 'hair');
  const image = exported.images[exported.textures[hairMaterial.pbrMetallicRoughness.baseColorTexture.index].source];
  const view = exported.bufferViews[image.bufferView];
  const binary = exportedBytes.subarray(20 + exportedBytes.readUInt32LE(12) + 8);
  const texture = await sharp(binary.subarray(view.byteOffset, view.byteOffset + view.byteLength))
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const mask = await sharp(Buffer.from(hairMask.mask, 'base64')).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  let sampled = 0;
  for (let i = 0; i < mask.data.length; i += 4) {
    if (mask.data[i] !== hairColor.index || mask.data[i + 2] !== 0) continue;
    const x = (i / 4) % mask.info.width;
    const y = Math.floor(i / 4 / mask.info.width);
    const at = (Math.floor(y * texture.info.height / mask.info.height) * texture.info.width +
      Math.floor(x * texture.info.width / mask.info.width)) * 4;
    const [r, g, b] = texture.data.subarray(at, at + 3);
    assert.ok(r > g + 40 && r > b + 40, `painted red ${r},${g},${b}`);
    if (++sampled >= 200) break;
  }
  assert.ok(sampled > 0);
  // PhysBones: one per spring group. Only the material count passes the Good limits.
  assert.deepEqual(rankOf(bundle.stats, 'pc').items.filter(({ rank }) => !['Excellent', 'Good'].includes(rank))
    .map(({ key, rank }) => [key, rank]), [['materials', 'Medium']]);
  assert.ok(bundle.physBones.length > 0 && bundle.physBones.length <= 8);
  assert.ok(bundle.physBoneColliders.length > 0 && bundle.physBoneColliders.length <= 8);
  for (const bone of bundle.physBones) {
    for (const key of ['pull', 'momentum', 'stiffness', 'gravityFalloff', 'gravity'])
      assert.ok(bone[key] >= 0 && bone[key] <= 1, `${bone.root} ${key} ${bone[key]}`);
    assert.ok(bone.radius > 0, bone.root);
    assert.equal(bone.endpoint.length, 3);
    assert.equal(exported.nodes.filter((node) => node.name === bone.root).length, 1, bone.root);
    for (const index of bone.colliders)
      assert.ok(bundle.physBoneColliders[index], `${bone.root} collider ${index}`);
  }
  // A PhysBone simulates its root too: a body bone there would shake the whole avatar.
  const human = new Set(exported.extensions.VRM.humanoid.humanBones.map(({ node }) => exported.nodes[node].name));
  assert.deepEqual(bundle.physBones.filter(({ root }) => human.has(root)), []);
  assert.equal(new Set(bundle.physBones.map(({ root }) => root)).size, bundle.physBones.length);
  // A limb never collides on one side only.
  for (const { colliders } of bundle.physBones) {
    const names = colliders.map((index) => bundle.physBoneColliders[index].node);
    for (const name of names.filter((entry) => /^(Left|Right)/.test(entry)))
      assert.ok(names.includes(name.startsWith('Left') ? name.replace('Left', 'Right') : name.replace('Right', 'Left')), name);
  }
  // Only the skirt, which follows the legs, may swing past 45 degrees.
  for (const { maxAngle, colliders } of bundle.physBones)
    assert.equal(maxAngle, colliders.some((index) => bundle.physBoneColliders[index].node === 'LeftUpperLeg') ? 90 : 45);
  // Hands move the hair, but not the clothes.
  const under = (name) => {
    const entry = exported.nodes.find((node) => node.name === name);
    return [name, ...(entry.children ?? []).flatMap((index) => under(exported.nodes[index].name))];
  };
  const onHead = new Set(under('Head'));
  assert.ok(bundle.physBones.some(({ touchable }) => touchable));
  for (const { root, touchable } of bundle.physBones) assert.equal(touchable, onHead.has(root), root);
  // A row of spheres along a leg becomes one capsule.
  const leg = bundle.physBoneColliders.find(({ node }) => node === 'LeftUpperLeg');
  assert.ok(leg.height > leg.radius * 2);
  assert.ok(Math.abs(Math.hypot(...leg.axis) - 1) < 1e-6);

  // Quest: colours are baked, so no mask materials, but the parameter list
  // (choices, toggles, colours) stays identical to PC in order and type
  // because VRChat syncs cross-platform parameters by position. Choices and
  // parts switch through the same shapes as PC. The model is merged and reduced to the mobile Medium rank.
  const quest = await createVrcInput({
    source: new Blob([bytes]), value, definition: source, name: 'Voxel Quest', label, encodeTexture, images, include: 'all', quest: true, features: { colors: true }
  });
  assert.equal(quest.quest, true);
  assert.deepEqual(quest.parameters, bundle.parameters);
  assert.deepEqual(quest.colors, bundle.colors);
  assert.deepEqual(quest.facePlan, bundle.facePlan);
  assert.deepEqual(quest.gesturePlan, bundle.gesturePlan);
  // MetaRoom's surprised face loops: the mouth trembles and the eyes dart about.
  const surprised = bundle.facePlan.expressions.find(({ id }) => id === 'metaroom:surprised');
  assert.equal(bundle.gesturePlan.mappings.find(({ gesture }) => gesture === 2).id, surprised.id);
  const curveOf = (key) => surprised.curves.find(({ expression, shape }) => (expression || shape) === key).values;
  for (const key of ['o', 'custom:mouthFrown', 'gazeLeft', 'gazeRight', 'gazeUp', 'gazeDown']) {
    const values = curveOf(key);
    assert.ok(Math.max(...values) - Math.min(...values) > 0.2, `${key} moves`);
    assert.ok(Math.abs(values[0] - values.at(-1)) < 0.01, `${key} loops`);
    assert.ok(values.every((value) => value >= 0 && value <= 1), key);
  }
  curveOf('o').forEach((value, i) => assert.ok(Math.abs(value + curveOf('custom:mouthFrown')[i] - 1) < 0.001));
  for (const { vrm } of [bundle, quest])
    assert.ok(readModel(Buffer.from(vrm, 'base64')).meshes.some(({ extras }) => extras.targetNames.includes('gazeLeft')));
  assert.deepEqual(quest.layers, bundle.layers);
  assert.deepEqual(quest.materials, []);
  assert.deepEqual(quest.physBoneColliders, []);
  assert.ok(quest.physBones.length > 0 && quest.physBones.length <= QUEST_LIMITS.physBones);
  const questModel = readModel(Buffer.from(quest.vrm, 'base64'));
  const node = (name) => {
    const found = questModel.nodes.filter((entry) => entry.name === name);
    assert.equal(found.length, 1, name);
    return found[0];
  };
  let affected = 0;
  for (const { root, endpoint, colliders } of quest.physBones) {
    assert.ok(!human.has(root), root);
    assert.equal(endpoint.length, 3);
    assert.deepEqual(colliders, []);
    const count = ({ children = [] }) => 1 + children.reduce((sum, index) => sum + count(questModel.nodes[index]), 0);
    affected += count(node(root));
  }
  assert.ok(affected <= QUEST_LIMITS.physBoneTransforms, `quest affected transforms ${affected}`);
  // One skinned mesh with an opaque and a transparent material.
  assert.deepEqual(questModel.nodes.filter(({ mesh }) => mesh !== undefined).map(({ name }) => name), ['Body']);
  const [body] = questModel.meshes;
  assert.deepEqual(body.primitives.map(({ material }) => questModel.materials[material].name), ['Quest Opaque', 'Quest Transparent']);
  const switches = new Set(quest.layers.flatMap(({ shapes }) => shapes));
  assert.ok([...switches].some((name) => name.startsWith('Hide ')));
  for (const name of switches) assert.ok(body.extras.targetNames.includes(name), `Quest shape ${name}`);
  assert.ok(questModel.skins[0].joints.length <= QUEST_LIMITS.bones);
  const triangles = body.primitives.reduce((sum, { indices }) => sum + questModel.accessors[indices].count / 3, 0);
  assert.ok(triangles <= QUEST_LIMITS.triangles && triangles > QUEST_LIMITS.triangles * 0.9, `quest triangles ${triangles}`);
  // Expressions keep working through the merged mesh.
  const group = (preset) => questModel.extensions.VRM.blendShapeMaster.blendShapeGroups.find(({ presetName }) => presetName === preset);
  for (const [preset, morph] of [['blink', 'blink'], ['a', 'a']]) {
    assert.ok(group(preset).binds.length > 0, preset);
    assert.ok(body.extras.targetNames.includes(morph), morph);
    for (const { index } of group(preset).binds) {
      const accessor = questModel.accessors[body.primitives[0].targets[index].POSITION];
      assert.ok(accessor.sparse.count > 1, preset);
    }
  }
});


test('VRChat plan rejects appearance layers that would explode into too many Animator states', () => {
  const definition = {
    zones: [], choices: [],
    toggles: Array.from({ length: 9 }, (_, i) => ({ id: `part${i}`, nodes: ['Body'] })),
    masks: {}
  };
  assert.throws(() => createVrcPlan(definition, {}, (_, item) => item.id),
    /needs 512 Animator states; the exporter limit is 256/);
});


test('VRChat plan reserves face-expression sync budget before allocating colour controls', () => {
  const definition = {
    zones: [{ id: 'hair', color: '#ffffff' }, { id: 'skin', color: '#ffffff' }],
    choices: [],
    toggles: Array.from({ length: 240 }, (_, i) => ({ id: `part${i}`, nodes: [`Part ${i}`] })),
    masks: { material: { zones: ['hair', 'skin'] } }
  };
  const withoutFace = createVrcPlan(definition, {}, (_, item) => item.id);
  const withFace = createVrcPlan(definition, {}, (_, item) => item.id, { reservedBits: 8 });
  assert.equal(withoutFace.colors.length, 2);
  assert.equal(withFace.colors.length, 1, 'manual face selection must reserve 8 sync bits before allocating colour parameters');
  assert.throws(() => createVrcPlan({
    ...definition,
    toggles: Array.from({ length: 249 }, (_, i) => ({ id: `part${i}`, nodes: [`Part ${i}`] }))
  }, {}, (_, item) => item.id, { reservedBits: 8 }), /need 257 expression-parameter bits/);
});

test('VRChat plan rejects expression parameters over the 256-bit budget', () => {
  const definition = {
    zones: [], choices: [],
    toggles: Array.from({ length: 257 }, (_, i) => ({ id: `part${i}`, nodes: [`Part ${i}`] })),
    masks: {}
  };
  assert.throws(() => createVrcPlan(definition, {}, (_, item) => item.id),
    /need 257 expression-parameter bits; VRChat allows 256/);
});



test('VRM face plan preserves standard presets and custom expression identities', async () => {
  const bytes = await readFile(new URL('../avatars/voxel.vrm', import.meta.url));
  const model = readModel(bytes);
  const face = createVrcFacePlan(model);
  assert.deepEqual(face.expressions.filter(({ preset }) =>
    ['joy', 'angry', 'sorrow', 'fun', 'blink', 'a'].includes(preset)).map(({ preset }) => preset),
  ['a', 'blink', 'joy', 'angry', 'sorrow', 'fun']);
  assert.ok(face.expressions.some(({ id, custom, bindCount }) =>
    id === 'custom:eyeSmile' && custom && bindCount > 0));
  assert.ok(face.expressions.some(({ id, materialValueCount }) =>
    id === 'custom:blush' && materialValueCount === 1));
});

test('VRChat face capability summary distinguishes VRM vowels from 15 visemes and OSC tracking', () => {
  const face = { expressions: [
    { preset: 'a', bindCount: 1 }, { preset: 'i', bindCount: 1 },
    { preset: 'u', bindCount: 1 }, { preset: 'e', bindCount: 1 },
    { preset: 'o', bindCount: 1 }, { preset: 'blink', bindCount: 1 }
  ] };
  assert.deepEqual(summarizeVrcFaceCapabilities(face), {
    vrmVowelPresets: ['a', 'i', 'u', 'e', 'o'],
    lipSync: { requestedMode: 'jaw-flap-blendshape', blendShapeName: 'a' },
    visemes: { configured: 0, required: 15, mode: 'not-configured' },
    oscFaceTracking: { enabled: false, reason: 'Use All Tracking Keys is intentionally disabled.' },
    unifiedExpressions: {
      useAllTrackingKeys: false,
      candidateKeys: ['EyeClosedLeft', 'EyeClosedRight']
    },
    eyeLook: { mode: 'humanoid-bone-rotation', requiredBones: ['LeftEye', 'RightEye'] }
  });
  assert.deepEqual(summarizeVrcFaceCapabilities({ expressions: [] }).lipSync, { requestedMode: 'jaw-flap-blendshape', blendShapeName: 'a' });
});

test('VRChat gesture plan maps only available expressions and resolves right-hand priority', () => {
  const face = { expressions: [
    { id: 'joy', preset: 'joy', custom: false },
    { id: 'angry', preset: 'angry', custom: false },
    { id: 'custom:eyeJito', preset: 'unknown', custom: true }
  ] };
  const plan = createVrcGesturePlan(face);
  assert.deepEqual(plan.mappings, [
    { id: 'custom:eyeJito', gesture: 3 },
    { id: 'joy', gesture: 4 },
    { id: 'angry', gesture: 6 }
  ]);
  assert.equal(resolveVrcGestureExpression(4, 6, plan), 'angry');
  assert.equal(resolveVrcGestureExpression(6, 4, plan), 'joy');
  assert.equal(resolveVrcGestureExpression(4, 0, plan), 'joy');
  assert.equal(resolveVrcGestureExpression(0, 6, plan), 'angry');
  assert.equal(resolveVrcGestureExpression(1, 2, plan), null);
  assert.equal(resolveVrcGestureExpression(3, 0, plan), 'custom:eyeJito');
  assert.deepEqual(createVrcGesturePlan({ expressions: [{ id: 'fun', preset: 'fun', custom: false }] }).mappings,
    [{ id: 'fun', gesture: 5 }]);
});

test('VRM face plan rejects duplicate standard presets and unnamed custom expressions', () => {
  assert.throws(() => createVrcFacePlan({ extensions: { VRM: { blendShapeMaster: {
    blendShapeGroups: [
      { name: 'joy', presetName: 'joy' }, { name: 'happy', presetName: 'joy' }
    ]
  } } } }), /Duplicate VRM expression/);
  assert.throws(() => createVrcFacePlan({ extensions: { VRM: { blendShapeMaster: {
    blendShapeGroups: [{ presetName: 'unknown' }]
  } } } }), /has no name/);
});


test('VRChat material expression curves use Unity indexed material binding paths', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /var prefix = materialIndex == 0 \? "material\." : "\[" \+ materialIndex \+ "\]\."/);
  assert.doesNotMatch(source, /"material\[" \+ materialIndex \+ "\]\."/);
});

test('VRChat exporter validates generated Unity material animation curves', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /private static void ValidateMaterialAnimationBindings\(/);
  assert.match(source, /AnimationUtility\.GetCurveBindings\(clip\)/);
  assert.match(source, /binding\.type == typeof\(Renderer\)/);
  assert.match(source, /binding\.propertyName\.StartsWith\(expected/);
  assert.match(source, /AnimationUtility\.GetEditorCurve\(clip, binding\) == null/);
  assert.match(source, /ValidateMaterialAnimationBindings\(animation, root\.transform, materialBindings\.Values\)/);
});

test('VRChat material expressions merge UniVRM texture scale and offset bindings', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /binding\.ValueName\.EndsWith\("_ST_S"/);
  assert.match(source, /binding\.ValueName\.EndsWith\("_ST_T"/);
  assert.match(source, /Substring\(0, propertyName\.Length - 3\)/);
  assert.match(source, /value\.x \+= offset\.x/);
  assert.match(source, /value\.z \+= offset\.z/);
  assert.match(source, /value\.y \+= offset\.y/);
  assert.match(source, /value\.w \+= offset\.w/);
  assert.match(source, /textureTransform = isTextureScale \|\| isTextureOffset/);
  assert.match(source, /renderer\.transform, typeof\(Renderer\), prefix \+ propertyName \+ suffix/);
  assert.doesNotMatch(source, /var component = renderer\.GetType\(\)/);
  assert.match(source, /Channel\("\.scale\.x", value\.x\)/);
  assert.match(source, /Channel\("\.scale\.y", value\.y\)/);
  assert.match(source, /Channel\("\.offset\.x", value\.z\)/);
  assert.match(source, /Channel\("\.offset\.y", value\.w\)/);
  assert.match(source, /target\.propertyName, target\.propertyType, value, target\.textureTransform/);
});

test('VRChat exporter generates manual and gesture expression states without replacing the Gesture layer', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /private static void AddFaceLayer/);
  assert.match(source, /GestureRight/);
  assert.match(source, /GestureLeft/);
  assert.match(source, /ManualFaceParameter, 0/);
  assert.match(source, /parameter\.name == EmoteParameter \? item\.value : parameter\.name == ManualFaceParameter \? index \+ 1 : index/);
  assert.match(source, /AddFaceLayer\(controller, root, data, blendShapeProxy\)/);
  assert.match(source, /VRCAvatarDescriptor\.AnimLayerType\.Gesture/);
  assert.match(source, /MaterialValueBinding/);
  assert.match(source, /BindMaterialValue/);
  assert.match(source, /materialValuesByExpression/);
  assert.doesNotMatch(source, /VRM expression material bindings are not animated yet/);
  assert.match(source, /private static void SetupNativeFaceTracking/);
  assert.match(source, /SetupNativeFaceTracking\(descriptor, eyelidRenderers\)/);
  assert.match(source, /var useNativeEyelids = !data\.quest/);
  assert.match(source, /if \(useNativeEyelids\) SetupNativeFaceTracking/);
  assert.match(source, /EyelidType\.Blendshapes/);
  assert.match(source, /descriptor\.enableFaceTracking = true/);
  assert.match(source, /descriptor\.useAllTrackingKeys = false/);
  assert.match(source, /FaceTrackingKey\.EyeClosedRight/);
  assert.match(source, /FaceTrackingKey\.EyeClosedLeft/);
  assert.match(source, /FaceTrackingBlendshapesSet/);
  assert.match(source, /faceTrackingMeshes = eyelidRenderers\.Distinct\(\)\.ToList\(\)/);
  assert.match(source, /faceTrackingBlendshapesSetList/);
  assert.match(source, /faceTrackingBlendshapeNames = names/);
  assert.match(source, /faceTrackingBlendshapeMultipliers = multipliers/);
  assert.match(source, /Enumerable\.Repeat\(string\.Empty, keyCount\)/);
  assert.match(source, /visemeBlendshapeNames = Enumerable\.Repeat\(string\.Empty, visemeCount\)/);
  assert.match(source, /EyelidType\.FaceTracking/);
  assert.match(source, /EyeGazeMode\.BoneRotation/);
  assert.match(source, /LipSyncStyle\.JawFlapBlendShape/);
});

test('VRChat exporter uses SDK 3.10.7 EyeRotations and Dynamics API types', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /using VRC\.Dynamics;/);
  assert.match(source, /CustomEyeLookSettings\.EyeRotations/);
  assert.match(source, /linked = false/);
  assert.match(source, /VRCPhysBoneColliderBase\.ShapeType\.Sphere/);
  assert.match(source, /VRCPhysBoneBase\.AdvancedBool\.False/);
  assert.match(source, /allowCollision = entry\.touchable \? VRCPhysBoneBase\.AdvancedBool\.True : VRCPhysBoneBase\.AdvancedBool\.False/);
  assert.match(source, /limitType = VRCPhysBoneBase\.LimitType\.Angle/);
});

test('VRChat face setup resolves eyelids, mouth and eye bones independently', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /FindBlendShapeRenderers\(root, "blink", "blink_l", "blink_r"\)/);
  assert.match(source, /FindBlendShapeRenderers\(root, "blink"\)\.FirstOrDefault\(\)/);
  assert.match(source, /FindBlendShapeRenderers\(root, "a"\)\.FirstOrDefault\(\)/);
  assert.match(source, /if \(leftEye && rightEye\)/);
  assert.match(source, /both Humanoid LeftEye and RightEye bones are required/);
  assert.match(source, /HasBlendShape\(eyelidRenderers, "blink_r"\)/);
  assert.match(source, /HasBlendShape\(eyelidRenderers, "blink_l"\)/);
  assert.match(source, /Quest eyelids need a shared 'blink' BlendShape/);
  assert.match(source, /descriptor\.VisemeSkinnedMesh = mouthRenderer/);
  assert.doesNotMatch(source, /var face = root\.GetComponentsInChildren<SkinnedMeshRenderer>/);
});

test('VRChat exporter fails explicitly for unsupported or missing material expression properties', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /throw new NotSupportedException\("VRM expression material property is not supported by the exporter/);
  assert.match(source, /if \(!foundProperty\)\s*throw new InvalidDataException\("VRM expression material property could not be animated/);
});

test('VRChat exporter preserves UniVRM MToon outline companion materials', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /var generatedName = "Model " \+ entry\.materialIndex;/);
  assert.match(source, /material\.name == entry\.name \|\| material\.name == generatedName/);
  assert.doesNotMatch(source, /material\.name == entry\.name \|\| material\.name == entry\.name \+ " \(Outline\)"/);
  assert.doesNotMatch(source, /Name ""OUTLINE""/);
});

test('VRChat Quest export emits a static performance audit artifact', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /WriteAudit\(root, folder, data\.quest\)/);
  assert.match(source, /QuestAudit\.txt/);
  assert.match(source, /AvatarPerformance\.CalculatePerformanceStats\(root\.name, root, stats, mobile\)/);
  // Hair and clothes are double-sided; only the particle shaders blend.
  assert.match(source, /VRChat\/Mobile\/Toon Standard/);
  assert.match(source, /SetFloat\("_Culling", cull\)/);
  assert.match(source, /VRChat\/Mobile\/Particles\/Alpha Blended/);
});

test('VRChat exporter keeps the loaded avatar and its material names', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  // CreateAsset renames objects to the file name; zone materials are found by name.
  assert.match(source, /asset is Material \? "\.mat" : "\.asset"/);
});

test('VRChat exporter transfers MToon surface properties and reports the conversion once', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /LogMToonConversion\(converted\);/);
  assert.match(source, /ControlType\.RadialPuppet,\s*subParameters = new\[\]/, 'radial menus drive their sub-parameter');
  assert.match(source, /var shadeTexture = material\.HasProperty\("_ShadeTexture"\)/);
  assert.match(source, /var bumpMap = material\.HasProperty\("_BumpMap"\)/);
  assert.match(source, /material\.SetTexture\("_BumpMap", bumpMap\)/);
  assert.match(source, /_BumpMap \(""Normal Map"", 2D\)/);
  assert.match(source, /UnpackScaleNormal\(tex2D\(_BumpMap, bumpUv\), _BumpScale\)/);
  assert.match(source, /var emissionMap = material\.HasProperty\("_EmissionMap"\)/);
  assert.match(source, /_EmissionMap \(""Emission Map""/);
  assert.match(source, /material\.SetTexture\("_ShadeTexture", shadeTexture\)/);
  assert.match(source, /material\.SetColor\("_ShadeColor", shadeColor\)/);
  assert.match(source, /struct SurfaceOutputToon/);
  assert.match(source, /float3 viewDir; float3 worldNormal; INTERNAL_DATA/);
  // Found by compiling in Unity: LightingToon_GI needs the UnityGI form, and
  // alphatest:_Cutoff already declares _Cutoff in the cutout variant.
  assert.match(source, /half4 LightingToon\(SurfaceOutputToon s, half3 viewDir, UnityGI gi\)/);
  assert.match(source, /var cutoff = variant == "Cutout" \? "" :/);
  assert.match(source, /ShaderUtil\.CompilePass\(probe, pass, true\)[\s\S]*ShaderUtil\.ShaderHasError\(shader\)/);
  assert.match(source, /WorldNormalVector\(IN, o\.Normal\)/);
  assert.match(source, /o\.Shade = Repaint\(main\.rgb, from, to\) \* \(tex2D\(_ShadeTexture, shadeUv\)\.rgb \+ 0\.001\) \/ \(main\.rgb \+ 0\.001\) \* _ShadeColor\.rgb/);
  assert.match(source, /c\.rgb = lerp\(s\.Shade, s\.Albedo, toon\) \* min\(light, 1\.0\)/);
  assert.match(source, /var rimTexture = material\.HasProperty\("_RimTexture"\)/);
  assert.match(source, /material\.SetTexture\("_RimTexture", rimTexture\)/);
  assert.match(source, /var sphereAdd = material\.HasProperty\("_SphereAdd"\)/);
  assert.match(source, /material\.SetTexture\("_SphereAdd", sphereAdd\)/);
  assert.match(source, /_SphereAdd \(""Sphere Add \/ MatCap"", 2D\)/);
  assert.match(source, /half3 worldNormalForMatcap = normalize\(WorldNormalVector\(IN, o\.Normal\)\)/);
  assert.match(source, /half2 matcapUv = viewNormalForMatcap\.xy \* 0\.5 \+ 0\.5/);
  assert.match(source, /o\.Emission \+= tex2D\(_SphereAdd, matcapUv\)\.rgb/);
  assert.match(source, /var uvAnimMask = material\.HasProperty\("_UvAnimMaskTexture"\)/);
  assert.match(source, /material\.SetTexture\("_UvAnimMaskTexture", uvAnimMask\)/);
  assert.match(source, /material\.SetFloat\("_UvAnimScrollX", uvAnimScrollX\)/);
  assert.match(source, /material\.SetFloat\("_UvAnimScrollY", uvAnimScrollY\)/);
  assert.match(source, /material\.SetFloat\("_UvAnimRotation", uvAnimRotation\)/);
  assert.match(source, /tex2D\(_UvAnimMaskTexture, IN\.uv_MainTex\)\.b/);
  assert.match(source, /centered\.x \* cosine \+ centered\.y \* sine/);
  assert.match(source, /-centered\.x \* sine \+ centered\.y \* cosine/);
  assert.match(source, /float2\(_UvAnimScrollX, _UvAnimScrollY\) \* _Time\.y \* mask/);
  assert.match(source, /_UvAnimRotation \* TwoPi \* _Time\.y \* mask/);
  assert.match(source, /if \(!uvAnimMask\) uvAnimMask = Texture2D\.whiteTexture/);
  assert.match(source, /material\.SetColor\("_RimColor", rimColor\)/);
  assert.match(source, /pow\(saturate\(1\.0 - dot\(normalize\(o\.Normal\), normalize\(IN\.viewDir\)\) \+ _RimLift\)/);
  assert.match(source, /o\.Emission \+= tex2D\(_RimTexture, rimUv\)/);
  assert.match(source, /o\.Emission = tex2D\(_EmissionMap, emissionUv\)\.rgb \* _EmissionColor\.rgb/);
  assert.match(source, /_EmissionMap \(""Emission Map""/);
});

test('VRChat Unity setup ZIP includes an installer that generates assets directly for SDK upload', async () => {
  const { readFile } = await import('node:fs/promises');
  const { createZip } = await import('../../src/plugins/avatar-export-for-vrc/zip.js');
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  const installer = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/Install-MetaroomVccTemplate.ps1', import.meta.url), 'utf8');
  const launcher = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/Install-MetaroomVccTemplate.bat', import.meta.url), 'utf8');
  assert.ok(installer.includes('VRCTemplates') && installer.includes('Avatar'));
  assert.ok(installer.includes('Templates') && installer.includes('MetaroomAvatar'));
  assert.ok(installer.includes('https://github.com/vrm-c/UniVRM.git?path=/Assets/UniGLTF#v0.128.1'));
  assert.ok(installer.includes('https://github.com/vrm-c/UniVRM.git?path=/Assets/VRM#v0.128.1'));
  assert.ok(installer.includes('[string]$ProjectPath'));
  assert.ok(installer.includes('Get-Command git'));
  assert.ok(installer.includes('Packages\\manifest.json'));
  assert.ok(installer.includes('exit 0'));
  assert.ok(launcher.includes('ExecutionPolicy Bypass'));
  assert.ok(launcher.includes('Install-MetaroomVccTemplate.ps1'));
  assert.ok(installer.includes('Assets') && installer.includes('Editor') && installer.includes('MetaroomVrcExporter.cs'));
  assert.ok(installer.includes('MetaroomExporter') && installer.includes('Editor'));
  assert.ok(source.includes('Assets/Metaroom/Avatars'));
  assert.ok(source.includes('SaveCurrentModifiedScenesIfUserWantsTo'));
  // The avatar goes to Assets only; placing it in a scene is up to the user.
  assert.ok(source.includes('EditorSceneManager.NewPreviewScene()'));
  assert.doesNotMatch(source, /EditorSceneManager\.(NewScene|OpenScene)\(/);
  assert.ok(source.includes('Selection.objects = prefabs'));
  assert.ok(source.includes('EditorApplication.ExecuteMenuItem("VRChat SDK/Show Control Panel")'));
  assert.ok(source.includes('MetaRoom/Generate VRChat Avatar'));
  assert.ok(source.includes('MetaRoom/Generate PC + Quest Avatars'));
  assert.ok(source.includes('ShowGenerated(Generate(pcInput), Generate(questInput))'));
  assert.ok(source.includes('private static string Generate('));
  assert.ok(source.includes('MetaRoom → Upload Selected Avatar (Current Platform)'));
  assert.ok(source.includes('The matching Quest JSON was not found'));
  assert.ok(source.includes('MetaRoom/Upload Selected Avatar (Current Platform)'));
  const plugin = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/index.js', import.meta.url), 'utf8');
  assert.ok(plugin.includes('{ ...await build(target), avatarLinkId }'));
  assert.ok(plugin.includes("target === 'quest' ? '-quest' : ''}.metaroom-vrc.json"));
  assert.ok(plugin.includes('Upload Selected Avatar (Current Platform)'));
  assert.ok(source.includes('IVRCSdkAvatarBuilderApi'));
  assert.ok(source.includes('BuildAndUpload reserves a new Blueprint ID itself'));
  assert.ok(source.includes('VRChat SDK completed the upload without assigning a Blueprint ID'));
  assert.ok(source.includes('if (pipeline && !string.IsNullOrEmpty(pipeline.blueprintId))'));
  assert.ok(!source.includes('VRCApi.CreateAvatarRecord'));
  assert.ok(source.includes('builder.BuildAndUpload(root, avatar, thumbnailPath'));
  assert.ok(source.includes('Choose a square VRChat avatar thumbnail'));
  assert.ok(source.includes('if (string.IsNullOrEmpty(thumbnailPath)) return;'));
  assert.ok(source.includes('SaveLinkedBlueprintId(linkId, pipeline.blueprintId)'));
  assert.ok(source.includes('LoadLinkedBlueprintId(data.avatarLinkId)'));
  assert.ok(source.includes('WriteAvatarLinkInfo(folder, data.avatarLinkId)'));
  assert.ok(source.includes('Pipeline Manager Blueprint ID differs'));
  assert.ok(!source.includes('ModelExporter'));
  assert.ok(!source.includes('AssetDatabase.ExportPackage'));
  assert.ok(!source.includes('.complete.zip'));
  const archive = await createZip([
    { name: 'Avatar/MetaroomExporter/Editor/MetaroomVrcExporter.cs', data: source },
    { name: 'Avatar/Install-MetaroomVccTemplate.ps1', data: installer },
    { name: 'Avatar/Install-MetaroomVccTemplate.bat', data: launcher },
    { name: 'Avatar/avatar.metaroom-vrc.json', data: '{"version":2,"vrm":"embedded-base64"}' }
  ], new Date(2026, 6, 15, 13, 45, 30));
  const bytes = Buffer.from(await archive.arrayBuffer());
  assert.equal(bytes.readUInt32LE(0), 0x04034b50, 'ZIP local file header');
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50, 'ZIP end of central directory');
  const centralOffset = bytes.readUInt32LE(bytes.length - 6);
  assert.equal(bytes.readUInt32LE(centralOffset), 0x02014b50, 'ZIP central directory');
  // Unity keeps the old compiled exporter when a replaced script has the same timestamp.
  for (const at of [10, centralOffset + 12]) {
    assert.equal(bytes.readUInt16LE(at), 13 << 11 | 45 << 5 | 15, 'ZIP entry time');
    assert.equal(bytes.readUInt16LE(at + 2), 46 << 9 | 7 << 5 | 15, 'ZIP entry date');
  }
  assert.equal(installer.match(/\.LastWriteTime = Get-Date/g)?.length, 2);
  assert.equal(bytes.readUInt16LE(centralOffset + 10), 0, 'entries use STORE compression for browser portability');
  assert.ok(bytes.includes(Buffer.from('MetaroomExporter/Editor/MetaroomVrcExporter.cs')));
  assert.ok(bytes.includes(Buffer.from('Install-MetaroomVccTemplate.bat')));

  const paired = await createZip([
    { name: 'Avatar/avatar.metaroom-vrc.json', data: JSON.stringify({ version: 2, quest: false, avatarLinkId: 'pair-123' }) },
    { name: 'Avatar/avatar-quest.metaroom-vrc.json', data: JSON.stringify({ version: 2, quest: true, avatarLinkId: 'pair-123' }) }
  ]);
  const pairedBytes = Buffer.from(await paired.arrayBuffer());
  assert.ok(pairedBytes.includes(Buffer.from('avatar-quest.metaroom-vrc.json')));
  assert.equal((pairedBytes.toString().match(/pair-123/g) || []).length, 2);
});

test('VRChat export includes only the chosen outfits and stays within the target ranks', async () => {
  const bytes = await readFile(new URL('../avatars/kernel.vrm', import.meta.url));
  const definition = readModel(bytes).extras.customize;
  const value = { choices: { top: 'kimono' } };
  const run = (options) => createVrcInput({
    source: new Blob([bytes]), value, definition, name: 'kernel', label: (_, item) => item.id, encodeTexture, images, dryRun: true, features: { colors: true }, ...options
  });
  const hides = ({ layers }) => new Set(layers.flatMap(({ shapes }) => shapes).filter((name) => name.startsWith('Hide ')));
  const choice = ({ parameters }, name) => parameters.find(({ id, toggle }) => id === name && !toggle);

  const worn = await run({});
  assert.equal(choice(worn, 'top'), undefined);
  assert.equal(choice(worn, 'bottom'), undefined);
  assert.equal(choice(worn, 'eyes').items.length, 3);
  assert.ok(hides(worn).has('Hide Kimono'));
  for (const absent of ['Jacket', 'Maid Blouse', 'Maid Skirt', 'Shorts', 'Hair Blunt']) assert.ok(!hides(worn).has(`Hide ${absent}`), absent);
  assert.ok(!worn.colors.some(({ id }) => ['jacket', 'maidDress', 'hakama'].includes(id)));
  assert.ok(worn.colors.some(({ id }) => id === 'kimono'));

  const chosen = await run({ include: { top: ['maidBlouse'], bottom: [] } });
  assert.deepEqual(choice(chosen, 'top').items.map(({ id }) => id), ['kimono', 'maidBlouse']);
  assert.equal(choice(chosen, 'top').initial, 0);
  assert.equal(choice(chosen, 'bottom'), undefined);
  assert.ok(hides(chosen).has('Hide Maid Blouse') && !hides(chosen).has('Hide Jacket'));

  for (const include of ['worn', 'all']) for (const quest of [false, true]) {
    const { stats } = await run({ include, quest });
    // Every hairstyle and the glasses add two materials, which passes the PC limit for Good (8).
    assert.equal(rankOf(stats, quest ? 'quest' : 'pc').rank, quest || include === 'all' ? 'Medium' : 'Good', `${include} ${quest}`);
    if (!quest) assert.equal(stats.materials, include === 'all' ? 10 : 8);
  }
  // PC and Quest share the parameter list, whatever the wardrobe.
  assert.deepEqual((await run({ include: { top: ['maidBlouse'] }, quest: true })).parameters, chosen.parameters);
});

test('Performance rank is the worst category', () => {
  const stats = { triangles: 1000, skinnedMeshes: 1, materials: 1, bones: 60, textureMegabytes: 5 };
  assert.equal(rankOf(stats, 'pc').rank, 'Excellent');
  assert.equal(rankOf({ ...stats, materials: 8 }, 'pc').rank, 'Good');
  assert.equal(rankOf({ ...stats, triangles: 70001 }, 'pc').rank, 'VeryPoor');
  assert.equal(rankOf({ ...stats, materials: 2 }, 'quest').rank, 'Medium');
});

test('VRChat zone shader paints received shadows with the shade colour', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  // An attenuated light colour would leave shadows black.
  assert.match(source, /half shadow = data\.atten;\s+data\.atten = 1\.0;\s+gi = UnityGlobalIllumination/);
});

test('VRChat export keeps the MToon materials and their textures without the colour menu', async () => {
  const bytes = await readFile(new URL('../avatars/kernel.vrm', import.meta.url));
  const original = readModel(bytes);
  const bundle = await createVrcInput({ source: new Blob([bytes]), value: { choices: {} }, definition: original.extras.customize,
    name: 'kernel', label: (_, item) => item.id, encodeTexture, images });
  assert.deepEqual(bundle.colors, []);
  assert.deepEqual(bundle.materials, []);
  assert.equal(rankOf(bundle.stats, 'pc').rank, 'Good');
  const exported = readModel(Buffer.from(bundle.vrm, 'base64'));
  const texture = (model, data, name) => {
    const properties = model.extensions.VRM.materialProperties.find((entry) => entry.name === name);
    assert.equal(properties.shader, 'VRM/MToon');
    const { byteOffset = 0, byteLength } = model.bufferViews[model.images[model.textures[properties.textureProperties._MainTex].source].bufferView];
    const start = 28 + data.readUInt32LE(12) + byteOffset;
    return data.subarray(start, start + byteLength);
  };
  // The eye reflection (lens) must not be merged into the effect material.
  for (const name of ['face', 'lens', 'hair', 'clothes'])
    assert.ok(texture(exported, Buffer.from(bundle.vrm, 'base64'), name).equals(texture(original, bytes, name)), name);
  // Without the colours, every part of the face has its own control and a radial menu where it can be gradual.
  assert.deepEqual(bundle.parameters.find(({ name }) => name === 'MetaRoom/Face/Manual').items.map(({ id }) => id),
    ['joy', 'angry', 'sorrow', 'fun', 'metaroom:surprised']);
  assert.equal(new Set(bundle.faceControls.map(({ name }) => name)).size, 16);
  assert.deepEqual(bundle.faceControls.filter(({ toggle }) => toggle).map(({ expression }) => expression), ['custom:sweat']);
  assert.deepEqual(bundle.faceControls.filter(({ steps }) => steps).map(({ expression }) => expression), ['custom:blush', 'custom:pale']);
});

test('VRChat exporter only makes MToon skip the hidden parts', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  assert.match(source, /o\.pos = dot\(v\.normal, v\.normal\) < 0\.25 \? 0 : projectedVertex;/);
  assert.match(source, /SetupZoneMaterials\(root, data, folder\);\s+SetupMToonMaterials\(root, folder\);/);
});

test('a single spring strand swings from its own root and leaves the body bone alone', () => {
  const model = {
    nodes: [{ name: 'Hips', children: [1, 3] }, { name: 'Skirt', translation: [0, -0.1, 0.1], children: [2] },
      { name: 'Skirt End', translation: [0, -0.1, 0] }, { name: 'Leg' }],
    extensions: { VRM: { humanoid: { humanBones: [{ bone: 'hips', node: 0 }] }, secondaryAnimation: {
      boneGroups: [{ bones: [1], hitRadius: 0.03, colliderGroups: [0] }],
      colliderGroups: [{ node: 0, colliders: [{ offset: { x: 0, y: -0.2, z: 0 }, radius: 0.09 }] }]
    } } }
  };
  const plan = planSprings(model, new Set([1, 2]), RANK_LIMITS.pc.Good);
  assert.deepEqual(plan.holders, []);
  assert.deepEqual(plan.physBones.map(({ root }) => root), ['Skirt']);
  // The collider keeps clear of the resting strand, so the two never push each other at rest.
  assert.ok(Math.abs(plan.physBoneColliders[0].radius - 0.07) < 1e-6);
});
