import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyDeadzone, createGamepadInput, readGamepad } from '../src/input/gamepad.js';

const pad = (axes = [0, 0, 0, 0], down = []) => ({
  connected: true,
  axes,
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 }))
});

test('遊びの内側は 0 になる', () => {
  assert.deepEqual(applyDeadzone(0.1, 0.05), { x: 0, y: 0 });
  assert.ok(Math.abs(applyDeadzone(1, 0).x - 1) < 1e-9);
});

test('十字キーも移動になる', () => {
  assert.deepEqual(readGamepad(pad([0, 0, 0, 0], [12, 15])).move, { x: 1, y: -1 });
});

test('押した瞬間に1回だけ操作を呼ぶ', () => {
  let current = pad();
  const pressed = [];
  const input = createGamepadInput({ getGamepads: () => [current], onPress: (a) => pressed.push(a) });
  input.poll();
  current = pad([0, 0, 0, 0], [0]);
  input.poll();
  input.poll();
  assert.deepEqual(pressed, ['jump']);
  assert.equal(input.held('jump'), true);
});
