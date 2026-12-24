import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCreatorApi } from '../src/creator-api.js';
import { createHooks } from '../src/plugins.js';

function setup(audioFactory) {
  const scene = new THREE.Scene();
  const hooks = createHooks();
  const assets = { url: (name) => (name === 'audio/click' ? 'click.mp3' : null) };
  const api = createCreatorApi({ scene, hooks, assets, audioFactory });
  const colliders = () => hooks.applyFilters('player:colliders', []);
  return { scene, hooks, api, colliders };
}

test('addBox places a mesh with a standable collider in one call', () => {
  const { scene, api, colliders } = setup();
  const box = api.addBox({ position: [0, 0.5, -3], color: 0x39d5ff });
  assert.equal(scene.children.includes(box), true);
  assert.equal(box.material.color.getHex(), 0x39d5ff);
  assert.deepEqual(colliders(), [{ minX: -0.5, maxX: 0.5, minZ: -3.5, maxZ: -2.5, topY: 1 }]);
  // 消すと当たり判定も外れる（見えない壁を残さない）
  assert.equal(box.dispose(), true);
  assert.equal(scene.children.includes(box), false);
  assert.deepEqual(colliders(), []);
  assert.equal(box.dispose(), false);
});

test('addBox defaults sit on the floor and accept size forms', () => {
  const { api, colliders } = setup();
  const box = api.addBox({ size: [2, 1, 1] });
  assert.deepEqual(box.position.toArray(), [0, 0.5, -3]);
  assert.equal(colliders()[0].maxX, 1);
  const plain = api.addBox({ collider: false, position: { x: 5 } });
  assert.equal(plain.position.x, 5);
  assert.equal(colliders().length, 1);
  assert.throws(() => api.addBox({ colour: 'red' }), /知らないオプション colour/);
  assert.throws(() => api.addBox({ size: 0 }), /size は正の数/);
  assert.throws(() => api.addBox({ position: ['a', 0, 0] }), /position/);
});

test('addSphere, addCylinder and addFloor place shapes without THREE boilerplate', () => {
  const { scene, api, colliders } = setup();
  const ball = api.addSphere({ radius: 0.5, position: [2, 0.5, -3], color: '#ff8800' });
  const pillar = api.addCylinder({ radius: 0.4, height: 1.2, position: [-2, 0.6, -3] });
  const floor = api.addFloor({ size: [10, 8], color: 0x334155 });
  assert.equal(scene.children.length, 3);
  assert.equal(ball.geometry.type, 'SphereGeometry');
  assert.equal(pillar.geometry.type, 'CylinderGeometry');
  assert.equal(floor.rotation.x, -Math.PI / 2);
  // 床は当たり判定なし、球と柱はあり
  assert.equal(colliders().length, 2);
  assert.ok(Math.abs(colliders()[1].topY - 1.2) < 1e-6);
});

test('addCollider attaches to a hand-made mesh and removes cleanly', () => {
  const { scene, api, colliders } = setup();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial());
  mesh.position.set(1, 1, -2);
  scene.add(mesh);
  const handle = api.addCollider(mesh, { top: false });
  assert.equal(colliders().length, 1);
  assert.equal(colliders()[0].topY, undefined);
  assert.equal(handle.remove(), true);
  assert.deepEqual(colliders(), []);
});

function fakeAudio() {
  const calls = { effects: [], sfx: [], loops: [] };
  const factory = () => ({
    addEffect: (name, spec) => calls.effects.push([name, spec]),
    playSfx: (name, delay, options) => {
      calls.sfx.push([name, delay, options]);
      return { stop: () => true };
    },
    playLoop: (name, options) => {
      calls.loops.push([name, options]);
      return { stop: () => true, set() {} };
    }
  });
  return { calls, factory };
}

test('playSound resolves asset names and passes volume, rate and pan', () => {
  const { calls, factory } = fakeAudio();
  const { api } = setup(factory);
  const handle = api.playSound('audio/click', { volume: 0.8, rate: 1.2, pan: -0.5, delay: 0.2 });
  assert.equal(typeof handle.stop, 'function');
  assert.deepEqual(calls.effects, [['click.mp3', { url: 'click.mp3' }]]);
  assert.equal(calls.sfx[0][0], 'click.mp3');
  assert.equal(calls.sfx[0][1], 0.2);
  assert.deepEqual(
    { gain: calls.sfx[0][2].gain, pan: calls.sfx[0][2].pan, rate: calls.sfx[0][2].rate },
    { gain: 0.8, pan: -0.5, rate: 1.2 }
  );
  assert.throws(() => api.playSound('nope'), /音が見つかりません/);
  assert.throws(() => api.playSound('audio/click', { loudness: 2 }), /知らないオプション loudness/);
  assert.throws(() => api.playSound('audio/click', { pan: 2 }), /pan は -1〜1/);
});

test('playSound shared sends to participants and the receiver plays it spatially', () => {
  const sender = fakeAudio();
  const a = setup(sender.factory);
  const sent = [];
  a.hooks.on('multiplayer:send', (name, data) => sent.push([name, data]));
  a.api.playSound('./bell.mp3', { shared: true, at: [0, 1, -3], volume: 0.5 });
  assert.deepEqual(sent, [['audio:play', { source: './bell.mp3', volume: 0.5, rate: 1, at: [0, 1, -3] }]]);
  // 共有しない場合は送らない
  a.api.playSound('./bell.mp3');
  assert.equal(sent.length, 1);
  assert.throws(() => a.api.playSound('./bell.mp3', { shared: true, loop: true }), /loop は自分の画面だけ/);

  const receiver = fakeAudio();
  const b = setup(receiver.factory);
  b.hooks.emit('multiplayer:event', 'audio:play', sent[0][1], { spatial: () => ({ gain: 0.4, pan: 0.3 }) });
  assert.equal(receiver.calls.sfx.length, 1);
  assert.equal(receiver.calls.sfx[0][2].gain, 0.2);
  assert.equal(receiver.calls.sfx[0][2].pan, 0.3);
  // 壊れたデータでは鳴らさない・落ちない
  b.hooks.emit('multiplayer:event', 'audio:play', { source: 42 }, {});
  b.hooks.emit('multiplayer:event', 'other', sent[0][1], {});
  assert.equal(receiver.calls.sfx.length, 1);
});

test('playSound loop returns a stoppable handle', () => {
  const { calls, factory } = fakeAudio();
  const { api } = setup(factory);
  const handle = api.playSound('./rain.mp3', { loop: true, volume: 0.3 });
  assert.deepEqual(calls.loops, [['./rain.mp3', { gain: 0.3, pan: 0 }]]);
  assert.equal(handle.stop(), true);
});
