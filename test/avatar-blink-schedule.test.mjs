import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleAutoBlink } from '@metaroom/avatar/avatar-expression.js';
import { isAutoBlinking, nextAutoBlinkIn } from '../src/avatar/blink-schedule.js';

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
