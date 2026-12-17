import assert from 'node:assert/strict';
import test from 'node:test';
import { bindableKey, keyLabel, matchesBinding, resolveBindings } from '../src/input/key-bindings.js';

const defaults = { forward: 'KeyW', jump: 'Space', menu: 'KeyR' };

test('保存した割り当ての重複や使えないキーは、初期キーか空いているキーにする', () => {
  assert.deepEqual(resolveBindings(defaults, { forward: 'KeyR', jump: 'F13' }), {
    forward: 'KeyR',
    jump: 'Space',
    menu: 'Control'
  });
});

test('キーの表記と照合', () => {
  assert.equal(keyLabel('Control'), 'Ctrl');
  assert.equal(keyLabel('Digit1'), '1');
  assert.equal(matchesBinding('ShiftLeft', 'Shift'), true);
  assert.equal(bindableKey('ControlRight'), 'Control');
  assert.equal(bindableKey('F1'), null);
});
