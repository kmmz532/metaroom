import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCreatorApi } from '../src/creator-api.js';
import { createHooks } from '../src/plugins.js';

function setup() {
  const scene = new THREE.Scene();
  const hooks = createHooks();
  const api = createCreatorApi({ scene, hooks });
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

test('sound has no core entry; it belongs to the audio plugin playSfx', () => {
  const { api } = setup();
  assert.equal(api.playSound, undefined);
});

test('addFloor は [幅, 奥行き] でも [幅, 高さ, 奥行き] でも同じ大きさになる', () => {
  const { api } = setup();
  for (const size of [[8, 6], [8, 1, 6]]) {
    const { width, height } = api.addFloor({ size }).geometry.parameters;
    assert.deepEqual([width, height], [8, 6]);
  }
});
