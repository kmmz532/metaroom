import assert from 'node:assert/strict';
import test from 'node:test';
import { createCanvasTextureRecovery, restoreCanvasDrawing } from '../src/canvas-texture.js';

function fakeTexture(width, height, flags = {}) {
  return {
    isTexture: true, isCanvasTexture: true,
    image: { width, height }, userData: {}, needsUpdate: false, ...flags
  };
}
function fakeScene(objects) {
  return {
    traverseVisible: visit => objects.filter(o => o.visible).forEach(visit),
    traverse: visit => objects.forEach(visit)
  };
}

test('resume recovery re-uploads canvas textures in bounded batches, visible first', () => {
  const visible = fakeTexture(256, 256);
  const hidden = fakeTexture(256, 256);
  const asset = fakeTexture(256, 256, { isCanvasTexture: false });
  const scene = fakeScene([
    { visible: false, material: { map: hidden } },
    { visible: true, material: { map: visible, other: asset } }
  ]);
  const recovery = createCanvasTextureRecovery(scene, { pixelBudget: 70_000, textureBudget: 8 });
  assert.equal(recovery.update(), 0);
  recovery.request();
  assert.equal(recovery.update(), 1);
  assert.equal(visible.needsUpdate, true);
  assert.equal(hidden.needsUpdate, false);
  assert.equal(recovery.update(), 1);
  assert.equal(hidden.needsUpdate, true);
  assert.equal(asset.needsUpdate, false);
  assert.equal(recovery.update(), 0);
});

test('mutable canvas repaint runs on context restore and unbinds on dispose', () => {
  const listeners = new Map();
  const canvas = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name)
  };
  const textureListeners = new Map();
  const texture = {
    image: canvas, needsUpdate: false,
    addEventListener: (name, fn) => textureListeners.set(name, fn)
  };
  let paints = 0;
  restoreCanvasDrawing(texture, () => { paints++; });
  listeners.get('contextrestored')();
  assert.equal(paints, 1);
  assert.equal(texture.needsUpdate, true);
  textureListeners.get('dispose')();
  assert.equal(listeners.has('contextrestored'), false);
});
