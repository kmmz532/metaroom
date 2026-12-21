import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { overlapsBoxXZ, resolveBoxXZ } from '../../src/physics/collision.js';
import { createCasinoCollisionBoxes, slotStopRotation } from '../rooms/ai-test-room/casino-layout.js';

const origin = { x: 80, z: -75 };
const colliders = createCasinoCollisionBoxes(origin);
const byId = id => colliders.find(box => box.id === id);

test('slot drums stop with the selected symbol centered in the front window', () => {
  for (let symbol = 0; symbol < 7; symbol++) {
    const from = 1.37;
    const to = slotStopRotation(symbol, from, 3, 7);
    const front = ((symbol * Math.PI * 2 / 7 - to) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    assert.ok(to > from + Math.PI * 6);
    assert.ok(Math.min(front, Math.PI * 2 - front) < 1e-9);
  }
});

test('slot cabinet blocks entry but leaves a reachable standing point in front', () => {
  const slot = byId('casino-slot-0');
  assert.ok(slot);
  const inside = new Vector3(origin.x - 25, 0, origin.z - 24.55);
  assert.equal(overlapsBoxXZ(inside, slot, 0.25), true);
  const approach = new Vector3(origin.x - 25, 0, origin.z - 23.30);
  assert.equal(overlapsBoxXZ(approach, slot, 0.25), false);
  resolveBoxXZ(inside, slot, 0.25);
  assert.equal(overlapsBoxXZ(inside, slot, 0.25), false);
});

test('roulette and blackjack tables block entry while their player sides remain open', () => {
  const roulette = byId('casino-roulette-table');
  const blackjack = byId('casino-blackjack-table');
  assert.ok(roulette && blackjack);
  assert.equal(overlapsBoxXZ(new Vector3(origin.x - 18, 0, origin.z - 17.5), roulette, 0.25), true);
  assert.equal(overlapsBoxXZ(new Vector3(origin.x - 18, 0, origin.z - 15.0), roulette, 0.25), false);
  assert.equal(overlapsBoxXZ(new Vector3(origin.x - 11, 0, origin.z - 17.5), blackjack, 0.25), true);
  assert.equal(overlapsBoxXZ(new Vector3(origin.x - 11, 0, origin.z - 15.0), blackjack, 0.25), false);
});

test('east entrance remains open between the two wall segments', () => {
  const position = new Vector3(origin.x - 6.35, 0, origin.z - 18);
  assert.equal(colliders.some(box => overlapsBoxXZ(position, box, 0.25)), false);
});
