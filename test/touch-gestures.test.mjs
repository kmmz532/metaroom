import test from 'node:test';
import assert from 'node:assert/strict';
import { createPinchZoom, createJoystick } from '../src/input/touch.js';

function surface() {
  const listeners = new Map();
  const captured = new Set();
  return {
    listeners,
    addEventListener(type, fn, options) { listeners.set(type, { fn, options }); },
    removeEventListener(type) { listeners.delete(type); },
    emit(type, event) { listeners.get(type)?.fn({ type, ...event }); },
    setPointerCapture(id) { captured.add(id); },
    hasPointerCapture(id) { return captured.has(id); },
    releasePointerCapture(id) { captured.delete(id); },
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

function stick(options = {}) {
  const el = surface(), target = surface(), knob = { style: {} }, doc = surface();
  el.ownerDocument = doc;
  el.getBoundingClientRect = () => ({ width: 100, height: 100, left: 0, top: 0 });
  const joystick = createJoystick(el, knob, { target, ...options });
  const press = (id = 7, extra = {}) => el.emit('pointerdown', {
    pointerId: id, pointerType: 'touch', button: 0, clientX: 100, clientY: 0, ...extra
  });
  const touch = (identifier, origin = el, x = 100, y = 0) => ({ identifier, target: origin, clientX: x, clientY: y });
  const native = (type, touches, changedTouches = []) => target.emit(type, { touches, changedTouches });
  const assertStopped = () => {
    assert.deepEqual(joystick.vector, { x: 0, y: 0 });
    assert.equal(joystick.sprint, false);
    assert.equal(knob.style.transform, 'translate(0px, 0px)');
  };
  return { el, target, doc, knob, joystick, press, touch, native, assertStopped };
}

test('window capture releases the stick even when the pointer ends outside it', () => {
  const { el, target, joystick, press, assertStopped } = stick();
  assert.equal(target.listeners.get('pointerup').options, true);
  press();
  assert.equal(joystick.sprint, true);
  target.emit('pointerup', { pointerId: 8 }); // other finger must not stop walking
  assert.equal(joystick.sprint, true);
  target.emit('pointerup', { pointerId: 7 });
  assertStopped();
  assert.equal(el.hasPointerCapture(7), false);
  target.emit('pointermove', { pointerId: 7, clientX: 100, clientY: 0 });
  assertStopped();
  press(9);
  target.emit('pointercancel', { pointerId: 9 });
  assertStopped();
});

test('native touch release clears a lost pointer sequence without ending a different finger', () => {
  const { el, joystick, press, touch, native, assertStopped } = stick();
  press(7);
  const moving = touch(134), other = touch(200, {}); // IDs intentionally differ from pointer IDs
  native('touchstart', [moving], [moving]);
  el.emit('touchstart', { touches: [moving], changedTouches: [moving] });
  native('touchstart', [moving, other], [other]);
  native('touchend', [moving], [other]);
  assert.equal(joystick.sprint, true);
  const stillOnStick = touch(135);
  native('touchstart', [moving, stillOnStick], [stillOnStick]);
  el.emit('touchstart', { touches: [moving, stillOnStick], changedTouches: [stillOnStick] });
  native('touchend', [stillOnStick], [moving]); // pointerup never arrives
  assertStopped();
  native('touchmove', [stillOnStick], [stillOnStick]);
  assertStopped(); // no implicit handoff to the second finger
});

test('touch-only input and touchstart-before-pointerdown both recover on cancellation', () => {
  const { el, joystick, press, touch, native, assertStopped } = stick();
  const first = touch(22);
  el.emit('touchstart', { touches: [first], changedTouches: [first] });
  assert.equal(joystick.sprint, true);
  const moved = touch(22, el, 50, 86);
  native('touchmove', [moved], [moved]);
  assert.equal(joystick.vector.y, 1);
  native('touchcancel', [], [moved]);
  assertStopped();
  el.emit('touchstart', { touches: [first], changedTouches: [first] });
  press(9);
  native('touchend', [], [first]);
  assertStopped();
});

test('capture failure, lost capture and a new primary gesture never leave stale input', () => {
  const { el, target, joystick, press, assertStopped } = stick();
  el.setPointerCapture = () => { throw new Error('capture unavailable'); };
  press();
  assert.equal(joystick.sprint, true);
  target.emit('pointermove', { pointerId: 7, clientX: 50, clientY: 50 });
  assert.deepEqual(joystick.vector, { x: 0, y: 0 });
  target.emit('pointerup', { pointerId: 7 });
  assertStopped();
  press();
  target.emit('lostpointercapture', { pointerId: 7 });
  assertStopped();
  press();
  target.emit('pointerdown', { pointerId: 10, pointerType: 'touch', isPrimary: true, button: 0 });
  assertStopped();
  press(10);
  assert.equal(joystick.sprint, true);
});

test('blocked or hidden controls and browser lifecycle reset movement and sprint', () => {
  let blocked = false;
  const { el, target, doc, joystick, press, assertStopped } = stick({ blocked: () => blocked });
  press();
  blocked = true;
  joystick.sync();
  assertStopped();
  press(8);
  assertStopped();
  blocked = false;
  press(9);
  el.checkVisibility = () => false;
  joystick.sync();
  assertStopped();
  el.checkVisibility = () => true;
  press(10);
  doc.hidden = true;
  doc.emit('visibilitychange');
  assertStopped();
  doc.hidden = false;
  press(11);
  target.emit('pagehide');
  assertStopped();
  press(12);
  target.emit('orientationchange');
  assertStopped();
  press(13);
  joystick.dispose();
  assertStopped();
  assert.equal(target.listeners.size, 0);
  assert.equal(el.listeners.size, 0);
});
test('mouse move with no held button clears the stick after a missed release', () => {
  const { target, press, assertStopped } = stick();
  press(2, { pointerType: 'mouse' });
  target.emit('pointermove', { pointerId: 2, buttons: 0, clientX: 100, clientY: 0 });
  assertStopped();
});
