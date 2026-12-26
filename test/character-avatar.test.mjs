import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCharacter } from '../src/player/character.js';
import { createCharacterAvatar } from '../src/player/character-avatar.js';

const make = () => {
  const parent = new THREE.Group();
  return { parent, avatar: createCharacterAvatar({ models: [], parent, renderer: null, player: {} }) };
};

test('差し替えると前のアバターを取り除き、破棄すると何も残さない', async () => {
  const { parent, avatar } = make();
  assert.equal(avatar.object, null);
  assert.equal(await avatar.show(null), true);
  const first = avatar.object;
  assert.equal(first.visible, false);
  assert.equal(await avatar.show(null), true);
  assert.notEqual(avatar.object, first);
  assert.deepEqual(parent.children, [avatar.object]);
  avatar.dispose();
  assert.equal(avatar.ref, null);
  assert.equal(parent.children.length, 0);
});

test('後から求めた表示を優先し、取りやめた表示では前の姿を保つ', async () => {
  const { parent, avatar } = make();
  let finish;
  const slow = avatar.show(null, { wanted: () => new Promise((done) => { finish = done; }) });
  assert.equal(await avatar.show(null), true);
  const shown = avatar.object;
  finish(true);
  assert.equal(await slow, false);
  assert.equal(await avatar.show(null, { wanted: () => false }), false);
  await assert.rejects(avatar.show('unknown'));
  assert.equal(avatar.object, shown);
  assert.deepEqual(parent.children, [shown]);
});

test('座る高さに、表示中のアバターの寸法を使う', () => {
  const sitWith = (hipY) => {
    const character = createCharacter();
    const actor = new THREE.Group();
    character.place({ actor, root: actor, height: hipY * 2, rig: { hipY } });
    const seat = { x: 0, wz: 0, seatY: 0.45, faceYaw: 0 };
    character.actor.position.set(0, 0, 0.42);
    character.sitting.sitDown(seat);
    for (let t = 0; t < 4; t += 1 / 60) character.step(1 / 60, null);
    assert.equal(character.sitState.phase, 'seated');
    return character.actor.position.y + hipY;
  };
  for (const hipY of [0.6, 0.9]) assert.ok(Math.abs(sitWith(hipY) - (0.45 + hipY * 0.09)) < 1e-6);
});
