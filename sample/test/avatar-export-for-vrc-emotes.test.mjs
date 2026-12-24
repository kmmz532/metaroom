import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as THREE from 'three';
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
  const point = posed(baked, 'point', 0);
  assert.ok(point.at('rightHand').z < point.at('rightUpperArm').z - 0.25, 'the arm points forward');
  const clap = posed(baked, 'clap', 0.75);
  assert.ok(clap.at('leftHand').distanceTo(clap.at('rightHand')) < 0.15, 'the hands meet');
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
