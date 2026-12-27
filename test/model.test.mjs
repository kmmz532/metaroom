import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { fitModel } from '../src/world/model.js';

test('モデルは比率を保って大きさを合わせ、底面の中央が原点になる', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 6));
  mesh.position.set(10, 5, -3);
  const box = new THREE.Box3().setFromObject(fitModel(new THREE.Group().add(mesh), { height: 1 }));
  assert.deepEqual([box.min.toArray(), box.max.toArray()].map((list) => list.map((v) => +v.toFixed(6) + 0)), [[-0.25, 0, -0.75], [0.25, 1, 0.75]]);
});
