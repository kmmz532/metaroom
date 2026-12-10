import assert from 'node:assert/strict';
import test from 'node:test';
import { createKeyboardInput, dispatchKeyAction } from '../src/input/keyboard.js';

function fakeTarget() {
  const handlers = {};
  return {
    addEventListener: (type, fn) => (handlers[type] = fn),
    removeEventListener: (type) => delete handlers[type],
    fire: (type, e) => handlers[type]?.({ preventDefault() {}, target: {}, repeat: false, ...e })
  };
}

test('double tap of a movement key holds sprint until release', () => {
  const target = fakeTarget();
  const input = createKeyboardInput({ bindings: { forward: 'KeyW', sneak: 'Shift' }, target });
  target.fire('keydown', { code: 'KeyW', timeStamp: 0 });
  target.fire('keyup', { code: 'KeyW' });
  assert.equal(input.state.sprintHeld, false);
  target.fire('keydown', { code: 'KeyW', timeStamp: 200 });
  assert.equal(input.state.sprintHeld, true);
  assert.equal(input.movementKeyHeld('forward'), true);
  target.fire('keyup', { code: 'KeyW' });
  assert.equal(input.state.sprintHeld, false);
});

test('bindingHeld matches left and right modifiers', () => {
  const target = fakeTarget();
  const input = createKeyboardInput({ bindings: { sneak: 'Shift' }, target });
  target.fire('keydown', { code: 'ShiftLeft', timeStamp: 0 });
  assert.equal(input.bindingHeld('sneak'), true);
  input.releaseKeys();
  assert.equal(input.bindingHeld('sneak'), false);
});

test('canPress and typing targets are ignored', () => {
  const target = fakeTarget();
  let allowed = false;
  const input = createKeyboardInput({ bindings: {}, target, canPress: () => allowed });
  target.fire('keydown', { code: 'KeyA', timeStamp: 0 });
  assert.equal(input.keys.KeyA, undefined);
  allowed = true;
  target.fire('keydown', { code: 'KeyA', timeStamp: 0, target: { tagName: 'INPUT' } });
  assert.equal(input.keys.KeyA, undefined);
});

test('dispatchKeyAction runs the bound action', () => {
  let ran = 0;
  const e = { code: 'KeyJ', preventDefault() {} };
  assert.equal(dispatchKeyAction(e, { jump: 'KeyJ' }, { jump: () => ran++ }), 'jump');
  assert.equal(dispatchKeyAction(e, { jump: 'KeyJ' }, { jump: () => ran++ }, () => false), null);
  assert.equal(ran, 1);
});
