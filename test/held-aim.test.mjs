import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { clampHeldAim, heldDirection, heldTarget, lookHeldAim } from '../src/avatar/held.js';
import { createHeldAim } from '../src/player/held-aim.js';

const actorAt = (heading) => {
  const actor = new THREE.Group();
  actor.position.set(2, 0, -3);
  actor.rotation.y = heading;
  return actor;
};
const handFor = (heading, direction) => {
  const actor = actorAt(heading);
  const [yaw, pitch] = lookHeldAim(heading, direction.normalize());
  const hand = heldTarget(actor, 1.6, clampHeldAim([yaw, pitch, 0]), 1, new THREE.Vector3());
  return actor.worldToLocal((actor.updateMatrixWorld(), hand));
};

test('a pen is held up in front of the body, also when the camera faces the avatar', () => {
  for (const heading of [0, 1.2, -2.5]) {
    const ahead = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
    for (const direction of [ahead.clone(), ahead.clone().negate(), ahead.clone().negate().setY(-0.4)]) {
      const hand = handFor(heading, direction);
      assert.ok(hand.z > 0.35, `in front: ${hand.z}`);
      assert.ok(hand.x < 0, 'on the right');
      assert.ok(hand.y > 1.6 * 0.8, `raised: ${hand.y}`);
    }
  }
});

test('in first person, a held item is farther from the eyes and stays on the right', () => {
  const actor = actorAt(0);
  const hand = (firstPerson) => heldTarget(actor, 1.6, clampHeldAim(), 0, new THREE.Vector3(), { firstPerson }).sub(actor.position);
  const [usual, own] = [hand(0), hand(1)];
  assert.ok(own.z > usual.z + 0.1, `forward: ${own.z}`);
  assert.ok(own.x < usual.x && own.y < usual.y, 'out of the centre of the view');
});

test('the arm follows the view up and down', () => {
  const up = handFor(0, new THREE.Vector3(0, 0.5, 1));
  const down = handFor(0, new THREE.Vector3(0, -0.5, 1));
  assert.ok(up.y > down.y + 0.2);
});

test('keys turn the held item within its range, and another item starts straight', () => {
  let item = 'pen';
  let picks = 0;
  const held = new Set();
  const aim = createHeldAim({ current: () => item, pressed: (id) => held.has(id), onPick: () => picks++ });
  const run = (seconds) => { for (let i = 0; i < seconds * 60; i++) aim.update(1 / 60); };
  run(0.1);
  held.add('heldUp').add('heldRight').add('heldTiltRight');
  run(0.25);
  const [yaw, pitch, roll] = aim.value();
  assert.ok(yaw < -0.3 && pitch > 0.3 && roll > 0.4);
  const heading = heldDirection(0, aim.value(), new THREE.Vector3());
  assert.ok(heading.y > 0 && heading.x < 0);
  run(10);
  assert.deepEqual(aim.value(), clampHeldAim([-9, 9, 9]));
  held.clear();
  item = null;
  run(0.1);
  assert.deepEqual(aim.value(), [0, 0, 0]);
  item = 'ball';
  run(0.1);
  assert.equal(picks, 2);
});

test('broken aims from others are ignored', () => {
  for (const value of [undefined, null, 'x', [1, 2], [NaN, 0, 0], [0, '1', 0]]) assert.deepEqual(clampHeldAim(value), [0, 0, 0]);
});

test('manual arm uses the same keys without an item and gives way to an item', () => {
  let item = null;
  const held = new Set(['heldUp']);
  const aim = createHeldAim({ current: () => item, pressed: (id) => held.has(id) });
  aim.update(0.2);
  assert.deepEqual(aim.value(), [0, 0, 0]);
  assert.equal(aim.setManual(true), true);
  aim.update(0.2);
  assert.ok(aim.value()[1] > 0);
  assert.equal(aim.manualActive(), true);
  held.clear();
  item = 'pen';
  aim.update(0.2);
  assert.equal(aim.manualActive(), false);
  assert.equal(aim.setManual(true), false);
  assert.deepEqual(aim.value(), [0, 0, 0]);
  item = null;
  aim.update(0.2);
  assert.equal(aim.manualActive(), false);
  assert.equal(aim.setManual(true), true);
  aim.setManual(false);
  aim.update(0.2);
  assert.deepEqual(aim.value(), [0, 0, 0]);
});
