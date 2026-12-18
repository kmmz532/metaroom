import test from 'node:test';
import assert from 'node:assert/strict';
import { createPinchZoom, createJoystick } from '../src/input/touch.js';

function surface() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) { listeners.set(type, fn); },
    emit(type, event) { listeners.get(type)?.(event); },
    setPointerCapture() {},
    getBoundingClientRect() { return { width: 0, height: 0, left: 0, top: 0 }; }
  };
}
const fingers = (...xs) => ({ targetTouches: xs.map(([identifier, clientX]) => ({ identifier, clientX, clientY: 0 })) });

test('pinch resets its baseline when a finger is replaced or a third finger touches', () => {
  const el = surface(), factors = [];
  let ended = 0;
  const pinch = createPinchZoom(el, f => factors.push(f), { onEnd: () => ended++ });
  el.emit('touchstart', fingers([1, 0], [2, 100]));
  el.emit('touchmove', fingers([1, 0], [2, 200]));
  assert.deepEqual(factors, [.5]);
  el.emit('touchstart', fingers([1, 0], [2, 200], [3, 400]));
  assert.equal(pinch.isPinching(), false);
  el.emit('touchend', fingers([1, 0], [3, 400]));
  el.emit('touchmove', fingers([1, 0], [3, 200]));
  assert.deepEqual(factors, [.5, 2]);
  el.emit('touchmove', fingers([4, 0], [3, 800]));
  assert.deepEqual(factors, [.5, 2]);
  el.emit('touchcancel', fingers());
  assert.equal(pinch.isPinching(), false);
  assert.equal(ended, 3);
});
test('blocked gestures and zero distance never alter zoom', () => {
  const el = surface(), factors = [];
  let blocked = false;
  const pinch = createPinchZoom(el, f => factors.push(f), { blocked: () => blocked });
  el.emit('touchstart', fingers([1, 0], [2, 100]));
  blocked = true;
  el.emit('touchmove', fingers([1, 0], [2, 200]));
  assert.equal(pinch.isPinching(), false);
  blocked = false;
  el.emit('touchmove', fingers([1, 0], [2, 0]));
  assert.deepEqual(factors, []);
  el.emit('touchmove', fingers([1, 0], [2, 50]));
  el.emit('touchmove', fingers([1, 0], [2, 25]));
  assert.deepEqual(factors, [2]);
  pinch.reset();
  assert.equal(pinch.isPinching(), false);
});
test('hidden joystick does not produce NaN movement', () => {
  const el = surface(), knob = { style: {} };
  const joystick = createJoystick(el, knob, { target: surface() });
  el.emit('pointerdown', { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
  assert.deepEqual(joystick.vector, { x: 0, y: 0 });
});

test('joystick sprints beyond full walking input and releases with hysteresis', () => {
  const el = surface(), target = surface(), knob = { style: {} };
  el.getBoundingClientRect = () => ({ width: 100, height: 100, left: 0, top: 0 });
  const joystick = createJoystick(el, knob, { target });
  const move = (x, pointerId = 1) => el.emit('pointermove', { pointerId, clientX: x, clientY: 50 });
  el.emit('pointerdown', { pointerId: 1, button: 0, clientX: 86, clientY: 50 });
  assert.equal(joystick.vector.x, 1);
  assert.equal(joystick.sprint, false);
  move(99, 2);
  assert.equal(joystick.sprint, false);
  move(99);
  assert.equal(joystick.sprint, true);
  move(94);
  assert.equal(joystick.sprint, true);
  move(89);
  assert.equal(joystick.sprint, false);
  move(99);
  el.emit('pointercancel', { pointerId: 1 });
  assert.equal(joystick.sprint, false);
  assert.deepEqual(joystick.vector, { x: 0, y: 0 });
  el.emit('pointerdown', { pointerId: 2, button: 0, clientX: 99, clientY: 50 });
  assert.equal(joystick.sprint, true);
  target.emit('blur');
  assert.equal(joystick.sprint, false);
});
