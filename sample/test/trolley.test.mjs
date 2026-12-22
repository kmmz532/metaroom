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

class El {
  constructor() {
    this.children = [];
    this.listeners = new Map();
    this.classList = { add() {}, remove() {} };
    this.hidden = false;
  }
  append(...nodes) { this.children.push(...nodes); }
  remove() { this.removed = true; }
  setAttribute() {}
  setPointerCapture() {}
  addEventListener(type, fn) { this.listeners.set(type, fn); }
  fire(type) { this.listeners.get(type)?.({ pointerId: 1, preventDefault() {}, stopPropagation() {} }); }
}

globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};

function setup() {
  const panel = new El();
  const buttons = [new El(), new El()];
  let made = 0;
  globalThis.document = {
    hidden: false,
    body: { append() {} },
    createElement: () => (made++ === 0 ? panel : buttons[made - 2]),
    addEventListener() {}
  };
  // surface() のテクスチャ生成用キャンバスは別に要るので、createElement を差し替える前に確保しない。
  // 代わりに canvas らしき要素も El で返し、getContext を足す。
  const origCreate = globalThis.document.createElement;
  globalThis.document.createElement = (tag) => {
    if (tag === 'canvas') {
      const ctx = new Proxy({}, { get: (t, k) => t[k] ?? ((...a) => k === 'getImageData' || k === 'createImageData' ? { data: new Uint8ClampedArray(a[2] * a[3] * 4 || a[0] * a[1] * 4) } : { addColorStop() {} }) });
      return { width: 0, height: 0, getContext: () => ctx };
    }
    return origCreate(tag);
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
  const api = trolley({ group: new THREE.Group() }).setup(context);
  return { api, panel, buttons, hooks, seats };
}

test('座ると前後ボタンが出て、押している間だけ進み、離すと止まる', () => {
  const { api, panel, buttons, hooks, seats } = setup();
  assert.equal(panel.hidden, true);
  hooks.on.get('player:seated')(seats[0]);
  assert.equal(panel.hidden, false);
  const [back, forward] = buttons;
  forward.fire('pointerdown');
  assert.equal(api.isRunning(), true);
  hooks.on.get('frame')(1);
  assert.ok(api.position() > -6);
  forward.fire('pointerup');
  assert.equal(api.isRunning(), false);
  back.fire('pointerdown');
  assert.equal(api.isRunning(), true);
  back.fire('pointercancel');
  assert.equal(api.isRunning(), false);
});

test('スティック前後でも運転でき、立つと止まってボタンも消える', () => {
  const { api, panel, buttons, hooks, seats } = setup();
  hooks.on.get('player:seated')(seats[1]);
  const move = hooks.filter.get('input:move');
  assert.deepEqual(move({ forward: 1, right: 0 }), { forward: 0, right: 0 });
  assert.equal(api.isRunning(), true);
  buttons[1].fire('pointerdown');
  hooks.on.get('player:stood')();
  assert.equal(api.isRunning(), false);
  assert.equal(panel.hidden, true);
});
