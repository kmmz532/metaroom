import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { detachParts, fitModel } from '../src/world/model.js';

test('モデルは比率を保って大きさを合わせ、底面の中央が原点になる', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 6));
  mesh.position.set(10, 5, -3);
  const box = new THREE.Box3().setFromObject(fitModel(new THREE.Group().add(mesh), { height: 1 }));
  assert.deepEqual([box.min.toArray(), box.max.toArray()].map((list) => list.map((v) => +v.toFixed(6) + 0)), [[-0.25, 0, -0.75], [0.25, 1, 0.75]]);
});

test('1つにまとまったモデルから、つながった部品を切り離して動かせる。元の形は変えない', () => {
  const shape = mergeGeometries([new THREE.BoxGeometry(4, 2, 2), new THREE.BoxGeometry(0.1, 1, 0.5).translate(3, 0, 0), new THREE.BoxGeometry(0.1, 1, 0.5).translate(3, 0, 0.6)]);
  const triangles = shape.index.count;
  const model = fitModel(new THREE.Group().add(new THREE.Mesh(shape, new THREE.MeshStandardMaterial())), { height: 1 });
  model.position.set(5, 0, 5);
  model.rotation.y = Math.PI / 2;
  const seen = [];
  const parts = detachParts(model, (center, size) => {
    seen.push(size.x.toFixed(2));
    return size.x < 0.5 ? (center.z > 0.2 ? 'right' : 'left') : null;
  });
  assert.equal(seen.length, 3);
  assert.deepEqual(Object.keys(parts).sort(), ['left', 'right']);
  assert.equal(shape.index.count, triangles);
  const body = new THREE.Box3().setFromObject(model.children[0], true);
  const before = new THREE.Box3().setFromObject(parts.left, true);
  parts.left.position.z += 0.5;
  model.updateMatrixWorld(true);
  const after = new THREE.Box3().setFromObject(parts.left, true);
  assert.ok(Math.abs(before.max.y - before.min.y - 0.5) < 1e-6); // 高さ1 mに合わせた縮尺が保たれる
  assert.ok(after.min.distanceTo(before.min) > 0.2);
  assert.ok(body.getSize(new THREE.Vector3()).z < 2.01); // 本体には部品が残らない
});
