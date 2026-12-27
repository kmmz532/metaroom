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
  const canvas = { ...fakeTarget(), style: {}, setPointerCapture() {}, hasPointerCapture: () => false };
  const look = createLookInput({ canvas, rotate: (dx, dy) => rotations.push([dx, dy]), ...options });
  const fire = (type, event) => {
    for (const handler of listeners.get(type) ?? []) handler(event);
  };
  const swipe = (pointerType, dx) => {
    fire('pointerdown', { pointerId: 1, pointerType, button: 0, clientX: 0, clientY: 0 });
    fire('pointermove', { pointerId: 1, pointerType, clientX: dx, clientY: 0, movementX: dx, movementY: 0 });
    fire('pointerup', { pointerId: 1, pointerType, button: 0, clientX: dx, clientY: 0 });
  };
  return { look, rotations, swipe, fire, canvas };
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

test('pointer capture に失敗してもドラッグ操作を継続できる', () => {
  store.clear();
  const { look, rotations, fire, canvas } = setup();
  canvas.setPointerCapture = () => { throw new DOMException('pointer is no longer active', 'InvalidStateError'); };
  assert.doesNotThrow(() => fire('pointerdown', {
    pointerId: 3, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0
  }));
  fire('pointermove', { pointerId: 3, pointerType: 'mouse', buttons: 1, clientX: 40, clientY: 0 });
  fire('pointerup', { pointerId: 3, pointerType: 'mouse', button: 0, clientX: 40, clientY: 0 });
  assert.equal(rotations.length, 1);
  look.dispose();
});

test('pointerup を取りこぼしても次のスワイプで回る（連続スワイプ）', () => {
  store.clear();
  const { look, rotations, fire } = setup();
  // 1回目: pointerup が届かないまま指が離れた想定
  fire('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: 0, clientY: 0 });
  fire('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 0 });
  // 2回目: 新しい主ポインターで再開できる
  fire('pointerdown', { pointerId: 2, pointerType: 'touch', isPrimary: true, button: 0, clientX: 0, clientY: 0 });
  fire('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 0 });
  fire('pointerup', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 100, clientY: 0 });
  assert.equal(rotations.length, 2);
  assert.ok(rotations[1][0] > 0);
  look.dispose();
});

test('pointercancel のあとも次のスワイプで回る', () => {
  store.clear();
  const { look, rotations, fire } = setup();
  fire('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: 0, clientY: 0 });
  fire('pointercancel', { pointerId: 1, pointerType: 'touch' });
  fire('pointerdown', { pointerId: 2, pointerType: 'touch', isPrimary: true, button: 0, clientX: 0, clientY: 0 });
  fire('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 0 });
  assert.equal(rotations.length, 1);
  look.dispose();
});

test('キャンバスに touch-action: none が付き、dispose で戻る', () => {
  store.clear();
  const { look, canvas } = setup();
  assert.equal(canvas.style.touchAction, 'none');
  look.dispose();
  assert.equal(canvas.style.touchAction, '');
});
