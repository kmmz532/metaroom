import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { freezeStatic, mergeStaticMeshes } from '../src/static-batch.js';

const plain = (color) => {
  const material = new THREE.MeshLambertMaterial({ color });
  material.userData.bakeColor = true;
  return material;
};
function add(parent, material, x = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  mesh.position.x = x;
  parent.add(mesh);
  return mesh;
}

test('印の付いた素材は、色を頂点に書き込んで1つにまとめる', () => {
  const root = new THREE.Group();
  const red = plain(0xff0000);
  add(root, red, -2);
  add(root, plain(0x0000ff), 2);
  const other = add(root, new THREE.MeshLambertMaterial({ color: 0x00ff00 }));
  freezeStatic([root]);
  assert.equal(mergeStaticMeshes([root], new Set()), 2);
  assert.equal(root.children.length, 2);
  assert.ok(root.children.includes(other));
  const { geometry, material } = root.children.find((mesh) => mesh !== other);
  assert.equal(material.vertexColors, true);
  const { position, color } = geometry.attributes;
  for (let i = 0; i < position.count; i++)
    assert.deepEqual([color.getX(i), color.getY(i), color.getZ(i)], position.getX(i) < 0 ? [1, 0, 0] : [0, 0, 1]);
  // 元の素材は変えない
  assert.equal(red.vertexColors, false);
});

test('シェーダーを加えた素材は、印があっても色を書き込まない', () => {
  const root = new THREE.Group();
  const extended = plain(0xff0000);
  extended.onBeforeCompile = () => {};
  add(root, extended);
  add(root, plain(0x0000ff));
  freezeStatic([root]);
  assert.equal(mergeStaticMeshes([root], new Set()), 0);
});

test('動く部品は、その中だけでまとめる', () => {
  const root = new THREE.Group();
  const rotor = new THREE.Group();
  rotor.userData.moving = true;
  root.add(rotor);
  for (const parent of [root, rotor]) for (const color of [0xff0000, 0x0000ff]) add(parent, plain(color));
  freezeStatic([root]);
  assert.equal(mergeStaticMeshes([root], new Set()), 4);
  assert.equal(rotor.children.length, 1);
  assert.deepEqual(root.children.length, 2);
  assert.equal(rotor.matrixAutoUpdate, true);
});
