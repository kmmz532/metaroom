import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hideOccluders } from '../src/plugins/avatar-customize/occluders.js';

const mesh = (radius, x, y, z) => {
  const one = new THREE.Mesh(new THREE.SphereGeometry(radius, 8, 6), new THREE.MeshBasicMaterial());
  one.position.set(x, y, z);
  return one;
};
const avatarAt = (z) => {
  const actor = new THREE.Group(), root = new THREE.Group();
  const parts = [mesh(0.3, 0, 0.8, 0), mesh(0.12, 0, 1.5, 0), mesh(0.1, 0, 0.1, 0)]; // 胴・髪・靴
  root.add(...parts);
  actor.add(root);
  actor.position.z = z;
  return { actor, root, parts };
};

test('カスタマイズ中に手前へ来たアバターは、一部ではなく全体を隠し、閉じると戻す', () => {
  const scene = new THREE.Scene(), room = new THREE.Group();
  const target = avatarAt(0), near = avatarAt(1.2), aside = avatarAt(1.2);
  aside.actor.position.x = 3;
  const wall = mesh(5, 0, 0, 2), lamp = new THREE.PointLight();
  near.root.add(lamp);
  room.add(near.actor, aside.actor, wall, target.actor);
  scene.add(room);
  scene.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 0.8, 2.5);
  const masks = ({ parts }) => parts.map(({ layers }) => layers.mask);
  const occluders = hideOccluders({ camera, target: () => target.root });
  near.root.visible = true; // 表示を毎フレーム書き換える処理があっても、隠したままにする
  assert.deepEqual(masks(near), [0, 0, 0]);
  assert.deepEqual(masks(target), [1, 1, 1]);
  assert.deepEqual(masks(aside), [1, 1, 1]);
  assert.equal(wall.layers.mask, 1);
  assert.equal(lamp.layers.mask, 1, '明かりは消さない');

  near.actor.position.x = -3;
  scene.updateMatrixWorld(true);
  occluders.update();
  assert.deepEqual(masks(near), [1, 1, 1]);
  near.actor.position.x = 0;
  scene.updateMatrixWorld(true);
  occluders.update();
  occluders.dispose();
  assert.deepEqual(masks(near), [1, 1, 1]);
});
