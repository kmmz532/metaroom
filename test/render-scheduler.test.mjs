import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderScheduler } from '../src/render-scheduler.js';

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
  assert.equal(scheduler.consume(), false);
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
