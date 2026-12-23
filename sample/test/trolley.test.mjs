import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from 'three';

registerHooks({
  load: (url, context, next) => {
    if (url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    return next(url, url.endsWith('.json') ? { ...context, importAttributes: { type: 'json' } } : context);
  }
});
const { default: trolley } = await import('../plugins/trolley/index.js');

globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};

function setup() {
  globalThis.document = {
    hidden: false,
    addEventListener() {},
    createElement: () => {
      const ctx = new Proxy({}, { get: (t, k) => t[k] ?? ((...a) => k === 'getImageData' || k === 'createImageData' ? { data: new Uint8ClampedArray(a[2] * a[3] * 4 || a[0] * a[1] * 4) } : { addColorStop() {} }) });
      return { width: 0, height: 0, getContext: () => ctx };
    }
  };
  const hooks = { on: new Map(), filter: new Map() };
  const seats = [];
  const context = {
    t: (key) => key,
    register: (kind, id, value) => { if (kind === 'seat') seats.push(value.seat); },
    hooks: {
      on: (name, fn) => hooks.on.set(name, fn),
      filter: (name, fn) => hooks.filter.set(name, fn)
    },
    shared: { define() {} },
    invalidate() {},
    onDispose() {}
  };
  const group = new THREE.Group();
  const api = trolley({ group }).setup(context);
  return { api, hooks, seats, group };
}

test('座っている間、歩行入力の前後でトロッコが進み、入力を戻すと止まる', () => {
  const { api, hooks, seats } = setup();
  const move = hooks.filter.get('input:move');
  // 座っていないときは歩行入力をそのまま通し、トロッコは動かない
  assert.deepEqual(move({ forward: 1, right: 0 }), { forward: 1, right: 0 });
  assert.equal(api.isRunning(), false);
  hooks.on.get('player:seated')(seats[0]);
  // スティック前（スマホ）: 歩行としては止め、トロッコが前へ
  assert.deepEqual(move({ forward: 1, right: 0 }), { forward: 0, right: 0 });
  assert.equal(api.isRunning(), true);
  hooks.on.get('frame')(1);
  assert.ok(api.position() > -6);
  // 車輪は移動量ぶん転がる（前進で角度が減る）
  assert.ok(Math.abs(api.wheelAngle() + 1.2 / 0.17) < 1e-9);
  // スティックを戻すと止まる
  move({ forward: 0, right: 0 });
  assert.equal(api.isRunning(), false);
  // スティック後ろで後退
  move({ forward: -1, right: 0 });
  assert.equal(api.isRunning(), true);
  const before = api.position();
  hooks.on.get('frame')(0.5);
  assert.ok(api.position() < before);
});

test('立つと歩行入力で動かなくなる', () => {
  const { api, hooks, seats } = setup();
  hooks.on.get('player:seated')(seats[1]);
  const move = hooks.filter.get('input:move');
  move({ forward: 1, right: 0 });
  assert.equal(api.isRunning(), true);
  hooks.on.get('player:stood')();
  assert.equal(api.isRunning(), false);
  assert.deepEqual(move({ forward: 1, right: 0 }), { forward: 1, right: 0 });
  assert.equal(api.isRunning(), false);
});

test('枕木はInstancedMeshでまとめて描く', () => {
  const { group } = setup();
  const instanced = [];
  group.traverse((obj) => { if (obj.isInstancedMesh) instanced.push(obj); });
  assert.equal(instanced.length, 1);
  assert.ok(instanced[0].count > 20);
});
