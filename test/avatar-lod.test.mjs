import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createAvatarLod, setAvatarBounds, updateInterval } from '../src/avatar/avatar-lod.js';

const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.02, 100);
camera.position.set(0, 1.5, 0);
camera.lookAt(0, 1.5, -1);
camera.updateMatrixWorld(true);

function updates(position, options = {}) {
  const lod = createAvatarLod(camera);
  const ref = {};
  let count = 0;
  let total = 0;
  for (let i = 0; i < 240; i++) {
    lod.begin();
    const step = lod.due(ref, 1 / 60, { position, height: 1.6, ...options });
    if (step > 0) count++;
    total += step;
  }
  assert.ok(total > 3.7 && total <= 4.001, `${total}`);
  return count / 4;
}

test('updates become less frequent with distance and outside the view', () => {
  assert.equal(updates(new THREE.Vector3(0, 0, -3)), 60);
  const middle = updates(new THREE.Vector3(0, 0, -9));
  const far = updates(new THREE.Vector3(0, 0, -25));
  assert.ok(middle < 60 && middle > far, `${middle} ${far}`);
  assert.ok(far >= 9 && far <= 11, `${far}`);
  const behind = updates(new THREE.Vector3(0, 0, 5));
  assert.ok(behind >= 3 && behind <= 5, `${behind}`);
  assert.equal(updates(new THREE.Vector3(0, 0, -3), { visible: false }), behind);
});
test('a newly received action can force an update without breaking LOD timing', () => {
  const lod = createAvatarLod(camera);
  const ref = {};
  const options = { position: new THREE.Vector3(0, 0, -25), height: 1.6 };
  lod.begin();
  assert.ok(lod.due(ref, 1 / 60, options) > 0);
  lod.begin();
  assert.equal(lod.due(ref, 1 / 60, options), 0);
  lod.begin();
  assert.ok(lod.due(ref, 1 / 60, { ...options, force: true }) > 0);
  lod.begin();
  assert.equal(lod.due(ref, 1 / 60, options), 0, 'forced updates consume accumulated LOD time');
});

test('the interval grows with the square of the distance', () => {
  assert.equal(updateInterval(0.4), 0);
  assert.ok(Math.abs(updateInterval(0.1749999) / updateInterval(0.3499999) - 4) < 1e-3);
});
test('an avatar is updated in the frame it enters the view', () => {
  const lod = createAvatarLod(camera);
  const ref = {};
  const at = (z) => (lod.begin(), lod.due(ref, 1 / 60, { position: new THREE.Vector3(0, 0, z), height: 1.6 }));
  at(5);
  at(5);
  assert.equal(at(5), 0);
  assert.ok(at(-20) > 0);
});

test('avatar bounds follow the actor and let the renderer cull it', () => {
  const geometry = new THREE.BoxGeometry(0.5, 1.6, 0.3).translate(0, 0.8, 0);
  const count = geometry.attributes.position.count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4)
  );
  const mesh = new THREE.SkinnedMesh(geometry);
  const bone = new THREE.Bone();
  const root = new THREE.Group();
  const actor = new THREE.Group();
  actor.add(root);
  mesh.add(bone);
  mesh.scale.setScalar(0.01);
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([bone]));
  mesh.frustumCulled = false;
  setAvatarBounds({ root, actor, height: 1.6 });
  assert.equal(mesh.frustumCulled, true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  const visible = (x, z) => {
    actor.position.set(x, 0, z);
    actor.updateMatrixWorld(true);
    return frustum.intersectsObject(mesh);
  };
  assert.equal(visible(0, -5), true);
  assert.equal(visible(0, 5), false);
  assert.equal(visible(-30, -5), false);
  const sphere = mesh.boundingSphere.clone().applyMatrix4(mesh.matrixWorld);
  assert.ok(Math.abs(sphere.radius - 2) < 1e-6 && Math.abs(sphere.center.y - 0.8) < 1e-6);
});
