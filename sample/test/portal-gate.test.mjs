import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import portalGate from '../plugins/portal-gate/index.js';

function setup(t, options) {
  const saved = { document: globalThis.document, Path2D: globalThis.Path2D };
  const written = [], requests = [];
  const ctx = new Proxy({ measureText: (text) => ({ width: text.length * 60 }), fillText: (text) => written.push(text),
    getImageData: (_x, _y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }) },
    { get: (target, key) => target[key] ?? (() => {}), set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  globalThis.Path2D = class {};
  t.after(() => Object.assign(globalThis, saved));
  t.mock.method(THREE.TextureLoader.prototype, 'load', (url, done) => {
    requests.push(url);
    done(new THREE.Texture());
  });
  let frame;
  const api = portalGate(options).setup({
    assets: { url: (name) => `/${name}.webp` },
    shaders: { material: (_name, parameters) => Object.assign(new THREE.ShaderMaterial(), parameters) },
    hooks: { on: (_name, fn) => { frame = fn; } }
  });
  return { api, written, requests, frame: (dt) => frame(dt) };
}
const surfaceOf = (gate) => gate.children.find((part) => part.geometry?.type === 'CircleGeometry');

test('a gate names its destination, and a gate to another world has a second ring', (t) => {
  const { api, written } = setup(t);
  const rings = (gate) => gate.children.filter((part) => part.geometry?.type === 'TorusGeometry').length;
  assert.equal(rings(api.create({ sign: { name: 'Garden', note: 'To' } })), 1);
  assert.deepEqual(written, ['To', 'Garden']);
  assert.equal(rings(api.create({ external: true })), 2);
});

test('the view is fetched once when the gate is drawn, fades in, and can be turned off', (t) => {
  const { api, requests, frame } = setup(t, { showView: false });
  const surface = surfaceOf(api.create({ view: 'garden/portal-view' }));
  const amount = () => surface.material.uniforms.viewAmount.value;
  surface.onBeforeRender();
  frame(1);
  assert.deepEqual(requests, []);
  assert.equal(amount(), 0);
  api.setShowView(true);
  surface.onBeforeRender();
  surface.onBeforeRender();
  frame(0.3);
  assert.ok(amount() > 0 && amount() < 1);
  frame(1);
  assert.equal(amount(), 1);
  assert.deepEqual(requests, ['/garden/portal-view.webp']);
  api.setShowView(false);
  frame(1);
  assert.equal(amount(), 0);
});
