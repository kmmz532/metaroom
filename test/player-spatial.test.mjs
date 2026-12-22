import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createSpatialQuery } from '../src/player/spatial.js';
import { createSitState, createSitting } from '../src/player/sitting.js';

const floors = [
  { id: 'ground', minX: -5, maxX: 5, minZ: -5, maxZ: 5, topY: 0 },
  { id: 'mezzanine', minX: -5, maxX: 5, minZ: -5, maxZ: 5, topY: 3 }
];

test('重なった平面でも現在位置の高さから正しい床面を選ぶ', () => {
  const actor = new THREE.Group();
  actor.position.set(0, 3, 0);
  const spatial = createSpatialQuery({ actor, supports: () => floors });
  assert.equal(spatial.getCurrentSurface().id, 'mezzanine');
  actor.position.y = 0;
  assert.equal(spatial.getCurrentSurface().id, 'ground');
});

test('床面IDで同じ階を判定し、吹き抜け越しの別階を区別する', () => {
  const actor = new THREE.Group();
  actor.position.set(0, 3, 0);
  const spatial = createSpatialQuery({ actor, supports: () => floors });
  assert.equal(spatial.isSameSurface(actor.position, { x: 2, y: 3, z: 2 }), true);
  assert.equal(spatial.isSameSurface(actor.position, { x: 2, y: 0, z: 2 }), false);
});

test('椅子の利用可能性は水平距離だけでなく支持面も確認する', () => {
  const actor = new THREE.Group();
  actor.position.set(0, 3, 0);
  const spatial = createSpatialQuery({ actor, supports: () => floors });
  assert.equal(spatial.canReachSeat({ x: 0.5, wz: 0, seatY: 3.45 }), true);
  assert.equal(spatial.canReachSeat({ x: 0.5, wz: 0, seatY: 0.45 }), false);
});

test('床座りと立ち上がりは現在の床面高さを維持する', () => {
  const actor = new THREE.Group();
  actor.position.set(0, 3, 0);
  const state = createSitState();
  const spatial = createSpatialQuery({ actor, supports: () => floors });
  const sitting = createSitting({
    state,
    actor,
    spatial,
    hipY: () => 0.8,
    movement: {
      jumping: () => false,
      isProne: () => false,
      leaveProne() {},
      resolveCollisions() {},
      getSupportHeight: (position, step) => spatial.getSupportHeight(position, step),
      advanceGait() {}
    }
  });
  assert.ok(sitting.sitOnFloor());
  for (let i = 0; i < 200 && state.phase !== 'seated'; i++) sitting.update(0.02, false);
  assert.equal(state.phase, 'seated');
  assert.ok(actor.position.y > 2);
  sitting.standUp();
  for (let i = 0; i < 100 && state.active; i++) sitting.update(0.02, false);
  assert.equal(state.active, false);
  assert.ok(Math.abs(actor.position.y - 3) < 1e-6);
});

test('foot contact can extend to a low adjacent tread without changing exact surface identity', () => {
  const tread = { id: 'step', minX: 1, maxX: 2, minZ: 1, maxZ: 2, topY: 0.1 };
  const high = { ...tread, id: 'high', topY: 0.3 };
  const spatial = createSpatialQuery({ supports: () => [floors[0], tread, high] });
  const position = { x: 0.91, y: 0, z: 1.5 };
  assert.equal(spatial.getSurfaceAt(position).id, 'ground');
  assert.equal(spatial.getSupportHeight(position, 0.12, 0.12), 0.1);
  assert.equal(spatial.getSupportHeight(position, 0, 0.12), 0);
  assert.equal(spatial.getSupportHeight({ x: 0.91, y: 0, z: 0.91 }, 0.12, 0.12), 0);
});

test('round support surfaces do not support actors in the open middle', () => {
  const rim = { minX: -2, maxX: 2, minZ: -2, maxZ: 2, round: true, inner: 1, topY: 0.1 };
  const spatial = createSpatialQuery({ supports: () => [floors[0], rim] });
  assert.equal(spatial.getSupportHeight({ x: 0, y: 0, z: 0 }), 0);
  assert.equal(spatial.getSupportHeight({ x: 1.5, y: 0, z: 0 }), 0.1);
  assert.equal(spatial.getSupportHeight({ x: 0.91, y: 0, z: 0 }, 0.12, 0.12), 0.1);
});
