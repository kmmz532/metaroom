import assert from 'node:assert/strict';
import test from 'node:test';
import { createInputModes } from '../src/player/input-modes.js';

test('hold mode follows the key', () => {
  const modes = createInputModes();
  assert.deepEqual([true, true, false].map((held) => modes.read('sneak', held)), [true, true, false]);
});

test('toggle mode flips on each press and ignores holding', () => {
  const modes = createInputModes();
  modes.setMode('sprint', 'toggle');
  const keys = [true, true, false, false, true, false];
  assert.deepEqual(keys.map((held) => modes.read('sprint', held)), [true, true, true, true, false, false]);
});

test('reset clears the toggle without starting a new press', () => {
  const modes = createInputModes();
  modes.setMode('sneak', 'toggle');
  modes.read('sneak', true);
  assert.equal(modes.reset('sneak', true), true);
  assert.equal(modes.read('sneak', true), false);
  assert.equal(modes.read('sneak', false), false);
});
