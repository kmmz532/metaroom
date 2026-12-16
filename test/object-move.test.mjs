import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createObjectMover } from '../src/plugins/object-move/object-move.js';

function setup() {
  const scene = new THREE.Scene();
  const home = new THREE.Group();
  const hall = new THREE.Group();
  hall.position.x = 10;
  scene.add(home, hall);
  const group = new THREE.Group();
  home.add(group);
  const objects = new Map([
    ['box', { id: 'box', group, target: { x: 0, z: 0, wz: 0 }, initial: [0, 0, 0], radius: 0.3, lift: 0.5 }]
  ]);
  let area = 'home';
  const mover = createObjectMover({
    objects,
    area: { halfW: 2, halfD: 2 },
    areas: { hall: { bounds: { minX: 8, maxX: 12, minZ: -1, maxZ: 1 }, group: hall } },
    currentArea: () => area,
    colliders: [],
    player: () => new THREE.Group(),
    wrapAngle: (a) => a
  });
  return { mover, group, home, hall, setArea: (id) => (area = id) };
}

test('ほかのエリアに置き、元のエリアへ戻す', () => {
  const { mover, group, home, hall } = setup();
  assert.equal(mover.validate('box', [11, 0, 0, 'hall']), true);
  assert.equal(mover.validate('box', [13, 0, 0, 'hall']), false);
  assert.equal(mover.validate('box', [11, 0, 0, 'nowhere']), false);
  assert.equal(mover.validate('box', [1, 1, 0]), false);
  assert.equal(mover.apply('box', [11, 0.5, 1, 'hall']), true);
  assert.equal(group.parent, hall);
  assert.equal(group.position.x, 1);
  assert.deepEqual(mover.read('box'), [11, 0.5, 1, 'hall']);
  assert.equal(mover.apply('box', [1, 1, 0, 'home']), true);
  assert.equal(group.parent, home);
  assert.deepEqual(mover.read('box'), [1, 1, 0, 'home']);
});

test('持っている物は今いるエリアに置く', () => {
  const { mover, setArea } = setup();
  setArea('hall');
  const v = mover.carryPlacement(new THREE.Vector3(10, 0, 0), 0, 0);
  assert.equal(v[3], 'hall');
  setArea('home');
  assert.equal(mover.carryPlacement(new THREE.Vector3(0, 0, 0), 0, 0)[3], 'home');
});

test('ホストが確かめた位置は、まだ動かしていない物と重なっていても反映する', () => {
  const home = new THREE.Group();
  const item = (id, x) => {
    const group = new THREE.Group();
    group.position.x = x;
    home.add(group);
    return [id, { id, group, target: { x, z: 0, wz: 0 }, initial: [x, 0, 0], radius: 0.3, lift: 0.5 }];
  };
  const mover = createObjectMover({
    objects: new Map([item('a', 0), item('b', 1)]),
    area: { halfW: 2, halfD: 2 },
    colliders: [],
    player: () => new THREE.Group(),
    wrapAngle: (a) => a
  });
  const received = [1, 0, 0, 'home'];
  assert.equal(mover.validate('a', received), false);
  assert.equal(mover.apply('a', received, { overlap: false }), true);
  assert.deepEqual(mover.read('a'), received);
  assert.equal(mover.apply('a', [9, 0, 0, 'home'], { overlap: false }), false);
});

test('元の位置へは、向きの計算の誤差があっても戻せる', () => {
  const { mover } = setup();
  assert.equal(mover.validate('box', [0, 0, 2 * Math.PI, 'home']), true);
  assert.equal(mover.validate('box', [1e-9, 0, 1e-9, 'home']), true);
});
