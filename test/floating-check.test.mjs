import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { findFloating } from '../src/world/floating-check.js';

const box = (size, position) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial());
  mesh.position.set(...position);
  return mesh;
};

test('床や壁につながらない物だけを報告する', () => {
  const floor = box([6, 0.1, 6], [0, -0.05, 0]);
  const wall = box([6, 3, 0.2], [0, 1.5, -3]);
  const table = box([1, 0.8, 1], [0, 0.4, 0]);
  const cup = box([0.1, 0.1, 0.1], [0, 0.85, 0]);
  const sign = box([1, 0.5, 0.02], [0, 2, -2.885]);
  const lost = box([0.3, 0.6, 0.2], [2, 1.1, 1]);
  const lamp = box([0.3, 0.3, 0.3], [-2, 2, 1]);
  lamp.userData.floating = true;
  const [issue, ...rest] = findFloating(new THREE.Group().add(floor, wall, table, cup, sign, lost, lamp));
  assert.deepEqual([issue.kind, issue.at, rest.length], ['float', [2, 1.1, 1], 0]);
});

test('参加者が持っている物は報告しない', () => {
  const floor = box([6, 0.1, 6], [0, -0.05, 0]);
  const key = new THREE.Group().add(box([0.1, 0.2, 0.05], [0, 1, 0]));
  key.object = { following: { player: 'me', point: 'rightHand' } };
  const scene = new THREE.Group().add(floor, key);
  assert.deepEqual(findFloating(scene), []);
  key.object.following = null;
  assert.equal(findFloating(scene).length, 1);
});

test('地面より少し高い床のある部屋は、浮いた物としない', () => {
  const ground = box([80, 0.02, 80], [0, -0.11, 0]);
  const floor = box([6, 0.02, 6], [0, 0, 0]);
  const table = box([1, 0.8, 1], [0, 0.4, 0]);
  const lost = box([0.3, 0.6, 0.2], [2, 1.1, 1]);
  assert.deepEqual(findFloating(new THREE.Group().add(ground, floor, table, lost)).map(({ at }) => at), [[2, 1.1, 1]]);
  const high = box([6, 0.02, 6], [0, 3, 0]);
  assert.deepEqual(findFloating(new THREE.Group().add(ground, high)).map(({ at }) => at), [[0, 3, 0]]);
});

test('地面から離れた部屋は、浮いた物としない', () => {
  const ground = box([60, 0.02, 60], [0, 0, -60]);
  const floor = box([6, 0.2, 6], [0, 1.9, 0]);
  const wall = box([6, 3, 0.2], [0, 3.5, -3]);
  const canopy = box([4, 0.1, 4], [20, 3, 0]);
  const lamp = box([0.3, 0.3, 0.3], [20, 2.8, 0]);
  assert.deepEqual(findFloating(new THREE.Group().add(ground, floor, wall, canopy, lamp)).map(({ at }) => at[0]), [20]);
});
