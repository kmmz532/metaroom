import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCanvasTextureRecovery, restoreCanvasDrawing, staticCanvasTexture } from '../src/canvas-texture.js';

test('static canvas labels retain independent CPU pixels with the original texture orientation', () => {
  const pixels = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]);
  const map = staticCanvasTexture({ width: 1, height: 2, getContext: () => ({ getImageData: () => ({ data: pixels }) }) });
  pixels.fill(0);
  assert.ok(map.isDataTexture && map.generateMipmaps);
  assert.equal(map.flipY, false);
  assert.deepEqual([...map.image.data], [4, 5, 6, 255, 1, 2, 3, 255]);
});

test('resume refreshes shared canvas and static label textures once, visible before hidden, in bounded batches', () => {
  const scene = new THREE.Scene();
  const mesh = map => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map }));
  const a = new THREE.CanvasTexture({ width: 32, height: 32 });
  const b = new THREE.DataTexture(new Uint8Array(4), 1, 1); b.userData.refreshOnResume = true;
  const normal = new THREE.Texture({ width: 32, height: 32 });
  const hidden = mesh(b); hidden.visible = false;
  scene.add(hidden, mesh(a), mesh(a), mesh(normal));
  const versions = [a.version, b.version, normal.version];
  const recovery = createCanvasTextureRecovery(scene, { textureBudget: 1 });
  assert.equal(recovery.update(), 0);
  recovery.request();
  assert.equal(recovery.update(), 1);
  assert.deepEqual([a.version, b.version, normal.version], [versions[0] + 1, versions[1], versions[2]]);
  assert.equal(recovery.update(), 1);
  assert.deepEqual([a.version, b.version, normal.version], [versions[0] + 1, versions[1] + 1, versions[2]]);
  assert.equal(recovery.update(), 0);
});

test('a redrawable canvas restores its content and unregisters when disposed', () => {
  const canvas = new EventTarget();
  const texture = new THREE.CanvasTexture(canvas);
  let draws = 0;
  restoreCanvasDrawing(texture, () => draws++);
  const before = texture.version;
  canvas.dispatchEvent(new Event('contextrestored'));
  assert.equal(draws, 1);
  assert.equal(texture.version, before + 1);
  texture.dispose();
  canvas.dispatchEvent(new Event('contextrestored'));
  assert.equal(draws, 1);
});
