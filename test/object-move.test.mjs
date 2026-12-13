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
