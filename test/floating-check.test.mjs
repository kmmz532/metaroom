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
