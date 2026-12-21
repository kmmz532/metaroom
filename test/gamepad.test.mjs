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

test('プラグインはボタンで command を呼び、スティックを移動に足す', async () => {
  const { createPluginHost } = await import('../src/plugins.js');
  const { default: gamepad } = await import('../src/plugins/gamepad/index.js');
  let current = pad([0.5, -1, 0, 0]);
  globalThis.navigator ??= {};
  const original = Object.getOwnPropertyDescriptor(globalThis.navigator, 'getGamepads');
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis.navigator, 'getGamepads', { value: () => [current], configurable: true });
  globalThis.window = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  try {
    const host = createPluginHost();
    let jumped = 0;
    host.registries.register('command', 'jump', () => jumped++);
    host.use(gamepad());
    host.hooks.emit('simulation:tick', 0.016);
    current = pad([0.5, -1, 0, 0], [0]);
    host.hooks.emit('simulation:tick', 0.016);
    assert.equal(jumped, 1);
    const move = host.hooks.applyFilters('input:move', { forward: 0, right: 0 });
    assert.ok(move.forward > 0.85 && move.right > 0.4);
  } finally {
    if (original) Object.defineProperty(globalThis.navigator, 'getGamepads', original);
    else delete globalThis.navigator.getGamepads;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete globalThis.window;
  }
});

test('保存した割り当ては使えるボタン名だけを残す', async () => {
  const { loadGamepadBindings } = await import('../src/plugins/gamepad/index.js');
  assert.deepEqual(loadGamepadBindings({ jump: 'a', menu: 'y' }, { jump: 'b', menu: 'nope', other: 'x' }), {
    jump: 'b',
    menu: 'y'
  });
});

test('押したまま切断しても、つなぎ直した後の押下を受け付ける', () => {
  let pads = [pad([0, 0, 0, 0], [0])];
  const pressed = [];
  const input = createGamepadInput({ getGamepads: () => pads, onPress: (a) => pressed.push(a) });
  input.poll();
  pads = [];
  input.poll();
  pads = [pad([0, 0, 0, 0], [0])];
  input.poll();
  assert.deepEqual(pressed, ['jump', 'jump']);
});
