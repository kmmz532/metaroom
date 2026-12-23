import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createSitting, createSitState } from '../src/player/sitting.js';
import { attachSeat } from '../src/world/world-object.js';

function setup(seat) {
  const actor = { position: new THREE.Vector3(seat.x + 1.1, 0, seat.wz), rotation: { y: 0 } };
  const state = createSitState();
  const sitting = createSitting({
    state, actor, seats: () => [seat], hipY: () => 0.8,
    movement: { jumping: () => false, isProne: () => false, resolveCollisions: () => {}, advanceGait: () => {} }
  });
  return { actor, state, sitting };
}
const run = (sitting, seconds) => { for (let t = 0; t < seconds; t += 1 / 60) sitting.update(1 / 60, false); };

test('anchored seat world position follows its parent object', () => {
  const cart = new THREE.Group();
  cart.position.set(-6, 0, -30);
  const seat = attachSeat({ anchor: cart, local: { x: -0.35, y: 0.66, z: 0.24 }, localYaw: Math.PI / 2, floorY: 0, approachDistance: 1.1 });
  assert.equal(seat.x, -6.35);
  assert.equal(seat.wz, -29.76);
  assert.equal(seat.seatY, 0.66);
  cart.position.x = 3;
  assert.equal(seat.x, 2.65);
});

test('seated avatar follows a moving anchored seat and stands at the new place', () => {
  const cart = new THREE.Group();
  cart.position.set(-6, 0, -30);
  const seat = attachSeat({ anchor: cart, local: { x: -0.35, y: 0.66, z: 0 }, localYaw: Math.PI / 2, floorY: 0, approachDistance: 1.1 });
  const { actor, state, sitting } = setup(seat);
  sitting.sitDown(seat);
  run(sitting, 3);
  assert.equal(state.phase, 'seated');
  const seatedX = actor.position.x;
  // トロッコが走る
  for (let i = 0; i < 120; i++) { cart.position.x += 1.2 / 60; sitting.update(1 / 60, false); }
  assert.ok(Math.abs(actor.position.x - (seatedX + 2.4)) < 0.01,
    `avatar should move with cart: ${seatedX} -> ${actor.position.x}`);
  assert.ok(Math.abs(actor.position.z - seat.wz) < 0.1);
  // 降りると移動先の前に立つ
  sitting.standUp();
  run(sitting, 2);
  assert.equal(state.phase, 'none');
  assert.ok(Math.abs(actor.position.x - (seat.x + 1.1)) < 0.01,
    `stand position should be at moved seat front: ${actor.position.x} vs ${seat.x + 1.1}`);
});
