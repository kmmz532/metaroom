import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderScheduler } from '../src/render-scheduler.js';

function fakeScheduler() {
  let now = 100;
  let id = 0;
  let invalidations = 0;
  const timers = new Map();
  const scheduler = createRenderScheduler({
    now: () => now,
    onInvalidate: () => invalidations++,
    schedule(fn, delay) {
      const key = ++id;
      timers.set(key, { fn, delay });
      return key;
    },
    cancel(key) {
      timers.delete(key);
    }
  });
  return {
    scheduler,
    timers,
    setNow(value) { now = value; },
    fire(key) {
      const timer = timers.get(key);
      assert.ok(timer, `timer ${key} exists`);
      timers.delete(key);
      timer.fn();
    },
    invalidations: () => invalidations
  };
}

test('one-shot invalidations are coalesced until consumed', () => {
  const scheduler = createRenderScheduler();
  assert.equal(scheduler.needsFrame, false);
  assert.equal(scheduler.invalidate(), true);
  assert.equal(scheduler.invalidate(), false);
  assert.equal(scheduler.needsFrame, true);
  assert.equal(scheduler.consume(), true);
  assert.equal(scheduler.needsFrame, false);
  assert.equal(scheduler.consume(), false);
});

test('invalidations made after a consume request another frame', () => {
  const scheduler = createRenderScheduler();
  scheduler.invalidate();
  assert.equal(scheduler.consume(), true);
  assert.equal(scheduler.invalidate(), true);
  assert.equal(scheduler.consume(), true);
});

test('continuous leases keep frames active after one-shot requests are consumed', () => {
  const scheduler = createRenderScheduler();
  const releaseAnimation = scheduler.keepRendering('avatar-animation');
  const releaseRemote = scheduler.keepRendering('remote-interpolation');
  assert.equal(scheduler.needsFrame, true);
  assert.equal(scheduler.activeLeaseCount, 2);
  assert.deepEqual(scheduler.activeReasons, ['avatar-animation', 'remote-interpolation']);
  assert.equal(scheduler.consume(), true, 'acquiring a lease requests its first frame');
  assert.equal(scheduler.needsFrame, true);
  assert.equal(releaseAnimation(), true);
  assert.equal(releaseAnimation(), false);
  assert.equal(scheduler.needsFrame, true);
  assert.equal(releaseRemote(), true);
  assert.equal(scheduler.needsFrame, false);
});

test('a one-shot request and a continuous lease are independent', () => {
  const scheduler = createRenderScheduler();
  const release = scheduler.keepRendering('camera-damping');
  scheduler.invalidate();
  assert.equal(scheduler.consume(), true);
  assert.equal(scheduler.needsFrame, true);
  release();
  assert.equal(scheduler.needsFrame, false);
});

test('lease reasons are copied for diagnostics', () => {
  const scheduler = createRenderScheduler();
  scheduler.keepRendering('blink');
  const reasons = scheduler.activeReasons;
  reasons.push('not-a-real-lease');
  assert.deepEqual(scheduler.activeReasons, ['blink']);
});

test('scheduleAt requests one frame at a monotonic deadline', () => {
  const fake = fakeScheduler();
  const cancel = fake.scheduler.scheduleAt(500, 'blink');
  assert.equal(fake.timers.size, 1);
  assert.deepEqual(fake.scheduler.scheduledReasons, ['blink']);
  fake.setNow(499);
  assert.equal(fake.scheduler.needsFrame, false);
  fake.fire([...fake.timers.keys()][0]);
  assert.equal(fake.invalidations(), 1);
  assert.equal(fake.scheduler.needsFrame, true);
  assert.deepEqual(fake.scheduler.scheduledReasons, []);
  assert.equal(cancel(), false, 'cancelling after firing is harmless');
});

test('scheduleIn uses the injected monotonic clock and can be cancelled', () => {
  const fake = fakeScheduler();
  const cancel = fake.scheduler.scheduleIn(250, 'delayed-ui');
  const [id] = fake.timers.keys();
  assert.equal(fake.timers.get(id).delay, 250);
  assert.equal(fake.scheduler.activeScheduledCount, 1);
  assert.equal(cancel(), true);
  assert.equal(cancel(), false);
  assert.equal(fake.timers.size, 0);
  assert.equal(fake.invalidations(), 0);
});

test('completed schedule registrations become inactive for plugin cleanup', () => {
  const fake = fakeScheduler();
  const cancel = fake.scheduler.scheduleIn(0, 'once');
  const [id] = fake.timers.keys();
  fake.fire(id);
  assert.equal(cancel.active, false);
  assert.equal(fake.scheduler.activeScheduledCount, 0);
});

test('invalid deadlines are rejected', () => {
  const scheduler = createRenderScheduler();
  assert.throws(() => scheduler.scheduleAt(Infinity), TypeError);
  assert.throws(() => scheduler.scheduleIn(Number.NaN), TypeError);
});
