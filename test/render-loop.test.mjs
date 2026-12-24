import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderLoop } from '../src/render-loop.js';

function setup({ shouldContinue = () => false, onFrame = () => {} } = {}) {
  let callback = null;
  const calls = [];
  const loop = createRenderLoop({
    setAnimationLoop(next) {
      calls.push(next === null ? 'stop' : 'start');
      callback = next;
    },
    onFrame,
    shouldContinue
  });
  return {
    loop,
    calls,
    frame(time = 100) {
      assert.equal(typeof callback, 'function', 'an Animation Loop callback is installed');
      callback(time);
    },
    callback: () => callback
  };
}

test('renders one frame and sleeps when no more work is required', () => {
  const state = setup();
  assert.equal(state.loop.start(), true);
  assert.equal(state.loop.running, true);
  state.frame();
  assert.equal(state.loop.started, true);
  assert.equal(state.loop.running, false);
  assert.deepEqual(state.calls, ['start', 'stop']);
});

test('a wake installs one callback and duplicate wakes are coalesced', () => {
  const state = setup();
  state.loop.start();
  state.frame();
  assert.equal(state.loop.wake(), true);
  assert.equal(state.loop.wake(), false);
  assert.equal(state.calls.filter((call) => call === 'start').length, 2);
});

test('continuous work keeps the Animation Loop installed', () => {
  let active = true;
  const state = setup({ shouldContinue: () => active });
  state.loop.start();
  state.frame();
  assert.equal(state.loop.running, true);
  active = false;
  state.frame();
  assert.equal(state.loop.running, false);
});

test('sleep preserves the started state and can be reversed by wake', () => {
  const state = setup();
  state.loop.start();
  assert.equal(state.loop.sleep(), true);
  assert.equal(state.loop.started, true);
  assert.equal(state.loop.running, false);
  assert.equal(state.loop.wake(), true);
  assert.equal(state.loop.running, true);
});

test('stop prevents later invalidations from restarting the loop', () => {
  const state = setup();
  state.loop.start();
  state.loop.stop();
  assert.equal(state.loop.started, false);
  assert.equal(state.loop.running, false);
  assert.equal(state.loop.wake(), false);
  assert.deepEqual(state.calls, ['start', 'stop']);
});

test('onFrame can sleep or stop the loop without a second decision', () => {
  let state;
  state = setup({ onFrame: () => state.loop.sleep() });
  state.loop.start();
  state.frame();
  assert.equal(state.loop.running, false);
  assert.deepEqual(state.calls, ['start', 'stop']);
});

test('start again wakes a sleeping loop (autoUpdate then app.start)', () => {
  const state = setup();
  state.loop.start();
  state.frame();
  assert.equal(state.loop.running, false);
  assert.equal(state.loop.start(), false);
  assert.equal(state.loop.running, true);
});
