import assert from 'node:assert/strict';
import test from 'node:test';
import { createGraphicsSettings } from '../src/graphics-settings.js';

test('描く距離は、部屋の指定、アプリの指定の順に使う', () => {
  const camera = { far: 0, updateProjectionMatrix() {} };
  const { renderDistance } = createGraphicsSettings({
    renderer: { domElement: { style: {} } }, camera, quality: {}, hooks: { on() {} }, t: (key) => key, onChange() {}, viewDistance: 120
  });
  assert.equal(camera.far, 120);
  renderDistance.useRoom({ viewDistance: 50 });
  assert.equal(camera.far, 50);
  renderDistance.useRoom(null);
  assert.equal(camera.far, 120);
  renderDistance.set('near');
  assert.equal(camera.far, 60);
});
