import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleAutoBlink } from '@metaroom/avatar/avatar-expression.js';
import { createBlinkWakeup, isAutoBlinking, nextAutoBlinkIn } from '../src/avatar/blink-schedule.js';

test('finds the next deterministic blink onset using the shared sampler', () => {
  const clock = [123456, 0];
  const delay = nextAutoBlinkIn(clock);
  assert.ok(delay > 0 && delay < 8500, String(delay));
  assert.equal(sampleAutoBlink(clock[0], clock[1] + delay - 2), 0);
  assert.ok(sampleAutoBlink(clock[0], clock[1] + delay) > 0);
  assert.equal(isAutoBlinking(clock), false);
});

test('when already blinking, schedules the next blink after the current blink settles', () => {
  const clock = [9876, 2500];
  let onset = nextAutoBlinkIn(clock);
  assert.ok(onset > 0);
  const during = [clock[0], clock[1] + onset + 40];
  assert.equal(isAutoBlinking(during), true);
  const following = nextAutoBlinkIn(during);
  assert.ok(following > 100);
  assert.equal(sampleAutoBlink(during[0], during[1] + following), 0);
  assert.ok(sampleAutoBlink(during[0], during[1] + following + 2) >= 0);
});

test('invalid clocks do not schedule a blink', () => {
  assert.equal(nextAutoBlinkIn(null), null);
  assert.equal(nextAutoBlinkIn([1, -1]), null);
  assert.equal(nextAutoBlinkIn([1, Number.MAX_SAFE_INTEGER + 1]), null);
  assert.equal(isAutoBlinking([1]), false);
});

test('blink wakeup coalesces deadlines and supports pause, resume and disposal', () => {
  let now = 100;
  let next = 500;
  let invalidations = 0;
  let nextId = 0;
  const pending = new Map();
  const cancelled = new Set();
  const wakeup = createBlinkWakeup({
    readDelays: () => [next - now],
    invalidate: () => invalidations++,
    now: () => now,
    schedule(fn, delay) {
      const id = ++nextId;
      pending.set(id, { fn, delay });
      return id;
    },
    cancel(id) {
      cancelled.add(id);
      pending.delete(id);
    }
  });

  wakeup.update();
  assert.equal(pending.size, 1);
  const first = [...pending.keys()][0];
  now = 200;
  wakeup.update();
  assert.equal(pending.size, 1, 'a stable deadline is not rescheduled every frame');
  assert.equal([...pending.keys()][0], first);

  wakeup.pause();
  assert.equal(pending.size, 0);
  wakeup.resume();
  assert.equal(pending.size, 1);
  const resumed = [...pending.values()][0];
  assert.equal(resumed.delay, 300);

  [...pending.values()][0].fn();
  assert.equal(invalidations, 1);
  wakeup.dispose();
  wakeup.update();
  assert.equal(pending.size, 0);
  assert.ok(cancelled.size >= 1);
});
