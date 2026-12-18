import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFountainJets } from '../sample/rooms/garden/fountain.js';

test('fountain uses one moving droplet mesh with no rigid tubes and retains distance LOD', () => {
  const group = new THREE.Group();
  const update = createFountainJets(group, { x: 3, z: 5 });
  assert.equal(group.children.length, 1);
  const drops = group.children[0];
  assert.ok(drops.isInstancedMesh);
  assert.equal(drops.geometry.type, 'SphereGeometry');
  assert.equal(drops.count, 224);
  const matrix = new THREE.Matrix4();
  const initial = [];
  for (let i = 0; i < drops.count; i++) {
    drops.getMatrixAt(i, matrix);
    initial.push(matrix.clone());
    const position = new THREE.Vector3().setFromMatrixPosition(matrix);
    assert.ok(position.y >= .38 && position.y <= 1.8);
    assert.ok(Math.hypot(position.x - 3, position.z - 5) <= 1.36);
  }
  update(.1);
  drops.getMatrixAt(0, matrix);
  assert.notDeepEqual(matrix.elements, initial[0].elements);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(3, 2, 60);
  drops.onBeforeRender(null, null, camera);
  update(.1);
  assert.equal(drops.count, 16);
  camera.position.set(3, 2, 7);
  drops.onBeforeRender(null, null, camera);
  update(.1);
  assert.equal(drops.count, 224);
});
