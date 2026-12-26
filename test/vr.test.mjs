import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createVr } from '../src/xr/vr.js';

test('VRを終えると、カメラの親・位置・画角・投影が元に戻る', async () => {
  const camera = new THREE.PerspectiveCamera(45, 1.5, 0.1, 50);
  camera.position.set(1, 2, 3);
  camera.zoom = 1.2;
  camera.updateProjectionMatrix();
  const projection = camera.projectionMatrix.clone();
  const scene = new THREE.Scene();
  const rig = new THREE.Group();
  scene.add(camera, rig);
  const session = Object.assign(new EventTarget(), { end: async () => session.dispatchEvent(new Event('end')) });
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { xr: { requestSession: async () => session } } });
  try {
    const changes = [];
    const vr = createVr({ renderer: { xr: { setSession: async () => {} } }, camera, rig, onChange: (active) => changes.push(active) });
    await vr.enter();
    assert.equal(camera.parent, rig);
    // three.js が毎フレーム書き換える
    camera.fov = 100;
    camera.zoom = 1;
    camera.projectionMatrix.identity();
    camera.position.set(0, 1.6, 0);
    await vr.exit();
    assert.deepEqual(changes, [true, false]);
    assert.equal(camera.parent, scene);
    assert.deepEqual(camera.position.toArray(), [1, 2, 3]);
    assert.equal(camera.fov, 45);
    assert.equal(camera.zoom, 1.2);
    assert.deepEqual(camera.projectionMatrix.elements, projection.elements);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  }
});
