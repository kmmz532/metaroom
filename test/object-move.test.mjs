import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import objectMove, { createObjectMover } from '../src/plugins/object-move/index.js';
import { createRoom } from './support/entity-room.mjs';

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
  let room = 'home';
  const mover = createObjectMover({
    objects,
    room: { halfW: 2, halfD: 2 },
    rooms: { hall: { bounds: { minX: 8, maxX: 12, minZ: -1, maxZ: 1 }, group: hall } },
    currentRoom: () => room,
    colliders: [],
    player: () => new THREE.Group()
  });
  return { mover, objects, group, home, hall, setRoom: (id) => (room = id) };
}

test('ほかの部屋に置き、元の部屋へ戻す', () => {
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

test('持っている物は今いる部屋に置く', () => {
  const { mover, setRoom } = setup();
  setRoom('hall');
  const v = mover.carryPlacement(new THREE.Vector3(10, 0, 0), 0, 0);
  assert.equal(v[3], 'hall');
  setRoom('home');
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
    room: { halfW: 2, halfD: 2 },
    colliders: [],
    player: () => new THREE.Group()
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
    room: { halfW: 2, halfD: 2 },
    colliders: [],
    player: () => player,
    facing: () => view,
    share: { self: () => 'me', holder: () => 'me', hold: async () => true, release() {}, put: async () => true },
    isSeated: () => false,
    ui: { isOpen: () => false },
    showToast() {},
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
  assert.deepEqual(mover.carriedColliders(), [{ minX: -0.3, maxX: 0.3, minZ: -0.3, maxZ: 0.3, round: true }]);
  Object.assign(objects.get('box'), { top: 0.3, size: [0.4, 0.6] });
  mover.apply('box', [1, 0, Math.PI / 2, 'home']);
  const [box] = mover.carriedColliders();
  assert.equal(box.topY, 0.3);
  assert.ok(Math.abs(box.maxX - 1.3) < 1e-9 && Math.abs(box.maxZ - 0.2) < 1e-9);
  assert.equal(box.round, undefined);
  mover.apply('box', [1, 0, Math.PI / 4, 'home']);
  assert.equal(mover.carriedColliders()[0].polygon.length, 4);
});

test('canHandle が false の間は、持ち続けるが置けない', async () => {
  const { objects } = setup();
  let handle = true;
  const player = new THREE.Group();
  player.position.z = -0.6;
  const mover = createObjectMover({
    objects,
    room: { halfW: 3, halfD: 3 },
    colliders: [],
    player: () => player,
    canHandle: () => handle,
    share: { self: () => 'me', holder: () => 'me', hold: async () => true, release() {}, put: async () => true },
    isSeated: () => false,
    ui: { isOpen: () => false },
    showToast() {},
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

test('同時に持とうとしたら1人だけが動かし、置いた位置は全員と途中参加者に届く', async () => {
  const wait = () => new Promise((resolve) => setImmediate(resolve));
  const { host, screens: { a, b }, run, join, leave } = createRoom((_place, one) => {
    const { objects, group } = setup();
    Object.assign(one, { box: group, player: new THREE.Group() });
    one.mover = objectMove({
      objects, room: { halfW: 2, halfD: 2 }, colliders: [], player: () => one.player,
      isSeated: () => false, ui: { isOpen: () => false }, showToast() {}
    }).setup({ t: (key) => key, entities: one.service, hooks: { check: () => true } });
  }, { guests: ['a', 'b'] });
  const settle = async (ticks) => { for (let i = 0; i < ticks; i++) { run(1); await wait(); for (const one of [host, a, b]) one.mover.updateCarry([], 1 / 30); } };
  void a.mover.beginCarry('box');
  void b.mover.beginCarry('box');
  await settle(40);
  assert.equal(host.mover.holder('box'), 'a');
  assert.equal(a.mover.getCarry().phase, 'hold');
  assert.equal(b.mover.getCarry(), null);
  assert.deepEqual(b.notices, ['objectMove.busy']);
  a.player.position.set(1, 0, 0);
  await a.mover.placeCarry();
  await settle(40);
  const late = join('late');
  run(30);
  for (const one of [host, a, b, late]) {
    assert.deepEqual(one.box.position.toArray().map((v) => Math.round(v * 100) / 100), [1, 0, 0.72]);
    assert.equal(one.mover.holder('box'), null);
  }
  b.player.position.set(1, 0, 0);
  void b.mover.beginCarry('box');
  await settle(10);
  assert.equal(host.mover.holder('box'), 'b');
  leave('b');
  run(30);
  assert.equal(host.mover.holder('box'), null);
});
