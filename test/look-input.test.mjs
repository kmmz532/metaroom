import assert from 'node:assert/strict';
import { test } from 'node:test';

// prefs.js は読み込み時に document を見るので、先に用意してから import する
const listeners = new Map();
const fakeTarget = () => ({
  addEventListener(type, handler) {
    listeners.set(type, [...(listeners.get(type) ?? []), handler]);
  },
  removeEventListener(type, handler) {
    listeners.set(type, (listeners.get(type) ?? []).filter((h) => h !== handler));
  }
});
globalThis.document = {
  ...fakeTarget(),
  body: { classList: { toggle() {}, remove() {} } },
  pointerLockElement: null,
  querySelector: () => null
};
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value)
};
globalThis.addEventListener = (type, handler) => {
  listeners.set(type, [...(listeners.get(type) ?? []), handler]);
};
globalThis.removeEventListener = (type, handler) => {
  listeners.set(type, (listeners.get(type) ?? []).filter((h) => h !== handler));
};
const { createLookInput } = await import('../src/input/look.js');

function setup(options = {}) {
  listeners.clear();
  const rotations = [];
  const canvas = { ...fakeTarget(), setPointerCapture() {}, hasPointerCapture: () => false };
  const look = createLookInput({ canvas, rotate: (dx, dy) => rotations.push([dx, dy]), ...options });
  const fire = (type, event) => {
    for (const handler of listeners.get(type) ?? []) handler(event);
  };
  const swipe = (pointerType, dx) => {
    fire('pointerdown', { pointerId: 1, pointerType, button: 0, clientX: 0, clientY: 0 });
    fire('pointermove', { pointerId: 1, pointerType, clientX: dx, clientY: 0, movementX: dx, movementY: 0 });
    fire('pointerup', { pointerId: 1, pointerType, button: 0, clientX: dx, clientY: 0 });
  };
  return { look, rotations, swipe };
}

test('タッチのスワイプはマウスドラッグより大きく回る（画面幅で約190°）', () => {
  store.clear();
  const touch = setup();
  touch.swipe('touch', 390);
  const touchDegrees = (touch.rotations[0][0] * 180) / Math.PI;
  assert.ok(touchDegrees > 180 && touchDegrees < 200, `touch swipe rotated ${touchDegrees}°`);
  touch.look.dispose();

  const mouse = setup();
  mouse.swipe('mouse', 390);
  assert.ok(mouse.rotations[0][0] < touch.rotations[0][0]);
  mouse.look.dispose();
});

test('sensitivity オプションが既定の倍率になる', () => {
  store.clear();
  const { look, rotations, swipe } = setup({ sensitivity: 2 });
  assert.equal(look.state.sensitivity, 2);
  swipe('touch', 100);
  assert.ok(Math.abs(rotations[0][0] - 100 * 0.0085 * 2) < 1e-9);
  look.dispose();
});

test('保存済みのユーザー設定が sensitivity オプションより優先される', () => {
  store.clear();
  store.set('metaroom:look-sensitivity', '0.5');
  const { look } = setup({ sensitivity: 2 });
  assert.equal(look.state.sensitivity, 0.5);
  look.dispose();
});

test('範囲外の sensitivity は理由付きエラー', () => {
  store.clear();
  assert.throws(() => setup({ sensitivity: 10 }), /sensitivity must be between 0\.2 and 3/);
  assert.throws(() => setup({ sensitivity: Number.NaN }), /sensitivity must be between/);
  const { look } = setup();
  assert.throws(() => look.setSensitivity(0), /sensitivity must be between/);
  look.dispose();
});
