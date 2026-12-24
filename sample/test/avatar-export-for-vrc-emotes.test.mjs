import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { setupNaturalPoseAndBones } from '@metaroom/avatar/avatar-bones.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { applyHeadPose } from '../../src/avatar/joint-pose.js';
import { applyBodyPose } from '../../src/avatar/pose.js';
import { bakeEmotes } from '../../src/plugins/avatar-export-for-vrc/emotes.js';
import { createVrcInput } from '../../src/plugins/avatar-export-for-vrc/plan.js';
import { motionDefinition } from '../../src/plugins/emote-customize/motion.js';
import { EMOTE_DEFINITIONS } from '../../src/plugins/emotes/emotes.js';
import { encodeTexture, images, readModel } from './vrc-export-codec.mjs';

const bytes = await readFile(new URL('../avatars/voxel.vrm', import.meta.url));
const model = readModel(bytes);
const own = Object.entries(EMOTE_DEFINITIONS).map(([id, def]) => ({ id, label: id, def }));

// Rebuild the exported frame on the VRM nodes. VRM 0.x faces -Z, with its left side at -X.
function posed({ emoteBones, emotes }, id, ratio) {
  const nodes = model.nodes.map(({ name, translation = [0, 0, 0], rotation = [0, 0, 0, 1] }) => {
    const node = new THREE.Object3D();
    node.name = name;
    node.position.fromArray(translation);
    node.quaternion.fromArray(rotation);
    return node;
  });
  for (const [i, { children = [] }] of model.nodes.entries()) for (const child of children) nodes[i].add(nodes[child]);
  const human = Object.fromEntries(model.extensions.VRM.humanoid.humanBones.map(({ bone, node }) => [bone, nodes[node]]));
  const emote = emotes.find((entry) => entry.id === id);
  const frame = Math.round((emote.hipPositions.length / 3 - 1) * ratio);
  const rest = human.leftFoot.getWorldPosition(new THREE.Vector3()).y;
  human.hips.position.fromArray(emote.hipPositions, frame * 3);
  for (const [i, name] of emoteBones.entries())
    nodes.find((node) => node.name === name).quaternion.fromArray(emote.rotations, (frame * emoteBones.length + i) * 4);
  return { rest, at: (bone) => human[bone].getWorldPosition(new THREE.Vector3()) };
}

test('MetaRoom emotes are baked onto the VRM bones as seamless loops', () => {
  const baked = bakeEmotes(model, own);
  for (const emote of baked.emotes) {
    const frames = emote.hipPositions.length / 3;
    const size = baked.emoteBones.length * 4;
    assert.equal(emote.rotations.length, frames * size);
    assert.ok(emote.rotations.every(Number.isFinite));
    assert.deepEqual(emote.rotations.slice(0, size), emote.rotations.slice(-size), `${emote.id} loops`);
  }
  const wave = posed(baked, 'wave', 0.25);
  assert.ok(wave.at('rightHand').y > wave.at('rightLowerArm').y + 0.1, 'the waving forearm is raised');
  assert.ok(wave.at('leftHand').y < wave.at('leftUpperArm').y - 0.2, 'the other arm hangs');
  const hips = model.nodes[model.extensions.VRM.humanoid.humanBones.find(({ bone }) => bone === 'hips').node];
  for (const [i, value] of hips.translation.entries())
    assert.ok(Math.abs(baked.emotes[0].hipPositions[i] - value) < 0.03, 'the hips stay in place');
  const point = posed(baked, 'point', 0);
  assert.ok(point.at('rightHand').z < point.at('rightUpperArm').z - 0.25, 'the arm points forward');
});

// Load the skeleton the way the app does, without the meshes and textures that need a browser.
async function onScreen() {
  const nodes = model.nodes.map(({ mesh, skin, ...node }) => node);
  const { blendShapeMaster, firstPerson, materialProperties, secondaryAnimation, ...VRM } = model.extensions.VRM;
  const { asset, scene, scenes } = model;
  const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
  const { vrm } = (await loader.parseAsync(JSON.stringify({ asset, scene, scenes, nodes, extensionsUsed: ['VRM'],
    extensions: { VRM } }), '')).userData;
  VRMUtils.rotateVRM0(vrm);
  const root = new THREE.Group();
  const actor = new THREE.Group();
  actor.add(root.add(vrm.scene));
  actor.updateMatrixWorld(true);
  const rig = setupNaturalPoseAndBones(vrm.scene, vrm);
  const at = (bone) => vrm.humanoid.getRawBoneNode(bone).getWorldPosition(new THREE.Vector3());
  const hipY = at('hips').y;
  return (def, t) => {
    const emote = { id: 'emote', def, t, params: null, blend: 1 };
    applyBodyPose(0, 0, 0, 0, 0, 0, { root, actor, rig, emote, hipY });
    applyHeadPose(rig, root, emote);
    vrm.humanoid.update();
    actor.updateMatrixWorld(true);
    return at;
  };
}

test('baked emotes match the pose shown in MetaRoom', async () => {
  const pose = await onScreen();
  const custom = { ...motionDefinition({ step: 0.4, repeat: 2, frames: [
    { leftUpperArm: [0, 0, 90], rightUpperLeg: [-60, 0, 0], head: [0, 30, 0], leftIndex: [80, 80, 0] },
    { spine: [20, 0, 0], leftUpperLeg: [-40, 0, 0], leftLowerLeg: [60, 0, 0], hips: [10, 20, 0] }] }), period: 0.8 };
  const emotes = [...own, { id: 'custom', def: custom }];
  const baked = bakeEmotes(model, emotes);
  for (const { id, def } of emotes)
    for (const ratio of [0, 0.25, 0.5, 0.75]) {
      const steps = baked.emotes.find((emote) => emote.id === id).hipPositions.length / 3 - 1;
      const at = pose(def, Math.round(steps * ratio) * def.period / steps);
      const actual = posed(baked, id, ratio);
      for (const bone of ['hips', 'head', 'leftHand', 'rightHand', 'leftFoot', 'rightFoot', 'leftToes', 'leftIndexDistal']) {
        const expected = at(bone);
        const distance = actual.at(bone).distanceTo(new THREE.Vector3(-expected.x, expected.y, -expected.z));
        assert.ok(distance < 0.001, `${id} ${ratio} ${bone}: ${distance}`);
      }
    }
});

test('custom emotes keep their legs on the floor and carry the body offset in the hips', () => {
  const crouch = { leftUpperLeg: [-60, 0, 0], leftLowerLeg: [90, 0, 0], rightUpperLeg: [-60, 0, 0], rightLowerLeg: [90, 0, 0] };
  const motion = (frame) => ({ ...motionDefinition({ step: 0.5, repeat: 2, frames: [frame] }), period: 0.5 });
  const baked = bakeEmotes(model, [
    { id: 'crouch', def: motion(crouch) }, { id: 'jump', def: motion({ hips: [0, 50, 0], leftUpperArm: [0, 0, 90] }) }
  ]);
  const low = posed(baked, 'crouch', 0);
  assert.ok(low.at('hips').y < posed(baked, 'jump', 0).at('hips').y - 0.2);
  assert.ok(Math.min(low.at('leftToes').y, low.at('leftFoot').y) > -0.02 && low.at('leftFoot').y < low.rest + 0.15);
  assert.ok(posed(baked, 'jump', 0).at('leftFoot').y > low.rest + 0.2);
});

test('VRChat export lists both emote sets and leaves out the controls that are switched off', async () => {
  const run = (options) => createVrcInput({ source: new Blob([bytes]), value: { choices: {} }, definition: model.extras.customize,
    name: 'voxel', label: (_, item) => item.id, encodeTexture, images, dryRun: true, ...options });
  const emotesOf = ({ parameters }) => parameters.find(({ name }) => name === 'VRCEmote')?.items;
  const both = await run({ emotes: own });
  const items = emotesOf(both);
  assert.equal(new Set(items.map(({ id }) => id)).size, items.length);
  // 1-8 are VRChat's standing emotes and 9-16 its seated ones.
  assert.deepEqual(items.map(({ value }) => value), [17, 18, 19, 20, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(emotesOf(await run({ emotes: own.slice(0, 1), features: { vrcEmotes: false } })).map(({ value }) => value), [17]);
  const none = await run({ features: { vrcEmotes: false, expressionMenu: false, colors: false } });
  assert.equal(emotesOf(none), undefined);
  assert.ok(!none.parameters.some(({ name }) => name === 'MetaRoom/Face/Manual'));
  assert.deepEqual(none.colors, []);
  assert.ok(none.materials.length > 0, 'zones keep their fixed colours');
});
