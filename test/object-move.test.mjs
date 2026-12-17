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
  return { mover, objects, group, home, hall, setArea: (id) => (area = id) };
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

test('1人称で向いていない方の物を持っても、物の向きは変わらない', async () => {
  const home = new THREE.Group();
  const group = new THREE.Group();
  group.position.z = 0.6;
  group.rotation.y = 0.3;
  home.add(group);
  const player = new THREE.Group();
  const target = { x: 0, z: 0.6, wz: 0.6 };
  // カメラは物と反対の方を向いている
  const view = Math.PI;
  const mover = createObjectMover({
    objects: new Map([['chair', { id: 'chair', group, target, initial: [0, 0.6, 0.3], radius: 0.3, lift: 0.5 }]]),
    area: { halfW: 2, halfD: 2 },
    colliders: [],
    player: () => player,
    facing: () => view,
    locks: () => ({ self: () => null, acquire: async () => true, renew() {}, release() {}, owner: () => null }),
    isSeated: () => false,
    ui: { isOpen: () => false },
    showToast() {},
    wrapAngle: (a) => Math.atan2(Math.sin(a), Math.cos(a)),
    t: (key) => key
  });
  await mover.beginCarry('chair');
  for (let i = 0; i < 30; i++) mover.updateCarry([], 0.05);
  assert.equal(mover.getCarry().phase, 'hold');
  player.rotation.y = view;
  const held = mover.sampleCarry(mover.getCarry(), player.position, player.rotation.y);
  assert.ok(Math.abs(held.yaw - 0.3) < 1e-6);
});

test('置いた物の当たり判定は size と向きに合い、top があれば乗れる高さを持つ', () => {
  const { mover, objects } = setup();
  assert.deepEqual(mover.carriedColliders(), [{ minX: -0.3, maxX: 0.3, minZ: -0.3, maxZ: 0.3 }]);
  Object.assign(objects.get('box'), { top: 0.3, size: [0.4, 0.6] });
  mover.apply('box', [1, 0, Math.PI / 2, 'home']);
  const [box] = mover.carriedColliders();
  assert.equal(box.topY, 0.3);
  assert.ok(Math.abs(box.maxX - 1.3) < 1e-9 && Math.abs(box.maxZ - 0.2) < 1e-9);
});

test('canHandle が false の間は、持ち続けるが置けない', async () => {
  const { objects } = setup();
  let handle = true;
  const player = new THREE.Group();
  player.position.z = -0.6;
  const mover = createObjectMover({
    objects,
    area: { halfW: 3, halfD: 3 },
    colliders: [],
    player: () => player,
    canHandle: () => handle,
    locks: () => ({ self: () => null, acquire: async () => true, renew() {}, release() {}, owner: () => null }),
    isSeated: () => false,
    ui: { isOpen: () => false },
    showToast() {},
    wrapAngle: (a) => Math.atan2(Math.sin(a), Math.cos(a)),
    t: (key) => key
  });
  handle = false;
  await mover.beginCarry('box');
  assert.equal(mover.getCarry(), null);
  handle = true;
  await mover.beginCarry('box');
  for (let i = 0; i < 30; i++) mover.updateCarry([], 0.05);
  handle = false;
  mover.updateCarry([], 0.05);
  await mover.placeCarry();
  assert.equal(mover.getCarry().phase, 'hold');
  assert.equal(mover.canPlaceCarry(), false);
  handle = true;
  assert.equal(mover.canPlaceCarry(), true);
});
