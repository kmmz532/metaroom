import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderLoop } from '../src/render-loop.js';
import { createRenderScheduler } from '../src/render-scheduler.js';

function setup() {
  let now = 100;
  let timerId = 0;
  let callback = null;
  let invalidations = 0;
  const timers = new Map();
  const events = [];
  let loop;
  const scheduler = createRenderScheduler({
    now: () => now,
    onInvalidate() {
      invalidations++;
      loop?.wake();
    },
    schedule(fn, delay) {
      const id = ++timerId;
      timers.set(id, { fn, delay });
      return id;
    },
    cancel(id) { timers.delete(id); }
  });
  let forceContinuous = false;
  loop = createRenderLoop({
    setAnimationLoop(next) {
      events.push(next ? 'start' : 'stop');
      callback = next;
    },
    onFrame() {
      scheduler.consume();
      events.push('frame');
    },
    shouldContinue: () => scheduler.needsFrame || forceContinuous
  });
  return {
    scheduler, loop, events, timers,
    setNow(value) { now = value; },
    setForceContinuous(value) { forceContinuous = value; },
    frame(time = now) {
      assert.equal(typeof callback, 'function', 'the renderer has a scheduled frame');
      callback(time);
    },
    fireTimer(id) {
      const timer = timers.get(id);
      assert.ok(timer, `timer ${id} is scheduled`);
      timers.delete(id);
      timer.fn();
    },
    invalidations: () => invalidations
  };
}

test('the initial frame sleeps and invalidate wakes exactly one new frame', () => {
  const state = setup();
  state.loop.start();
  state.frame();
  assert.equal(state.loop.running, false);
  assert.equal(state.scheduler.needsFrame, false);
  state.scheduler.invalidate();
  assert.equal(state.loop.running, true);
  state.scheduler.invalidate();
  assert.equal(state.events.filter(event => event === 'start').length, 2);
  state.frame();
  assert.equal(state.loop.running, false);
  assert.deepEqual(state.events, ['start', 'frame', 'stop', 'start', 'frame', 'stop']);
});

test('a rendering lease keeps frames alive and releasing the last lease allows sleep', () => {
  const state = setup();
  state.loop.start();
  state.frame();
  const release = state.scheduler.keepRendering('test-animation');
  assert.equal(state.loop.running, true, 'acquiring a lease wakes a sleeping loop');
  state.frame();
  assert.equal(state.loop.running, true, 'the lease keeps the loop installed');
  assert.equal(release(), true);
  assert.equal(release(), false, 'lease release is idempotent');
  state.frame();
  assert.equal(state.loop.running, false);
});

test('a scheduled deadline wakes a sleeping loop for one frame', () => {
  const state = setup();
  state.loop.start();
  state.frame();
  const cancel = state.scheduler.scheduleAt(500, 'test-deadline');
  const [id] = state.timers.keys();
  state.setNow(499);
  assert.equal(state.loop.running, false);
  state.setNow(500);
  state.fireTimer(id);
  assert.equal(state.invalidations(), 1);
  assert.equal(state.loop.running, true);
  state.frame();
  assert.equal(state.loop.running, false);
  assert.equal(cancel(), false, 'a fired deadline cannot be cancelled twice');
});

test('the benchmark override keeps rendering continuous until disabled', () => {
  const state = setup();
  state.setForceContinuous(true);
  state.loop.start();
  state.frame();
  assert.equal(state.loop.running, true);
  state.frame();
  assert.equal(state.loop.running, true);
  state.setForceContinuous(false);
  state.frame();
  assert.equal(state.loop.running, false);
});

test('stop prevents a pending scheduled invalidation from waking the loop', () => {
  const state = setup();
  state.loop.start();
  state.frame();
  state.scheduler.scheduleIn(10, 'after-stop');
  const [id] = state.timers.keys();
  state.loop.stop();
  state.fireTimer(id);
  assert.equal(state.loop.started, false);
  assert.equal(state.loop.running, false);
});
