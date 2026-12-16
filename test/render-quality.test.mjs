import test from 'node:test';
import assert from 'node:assert/strict';
import { createResolutionScaler } from '../src/render-quality.js';

// cost(scale) はその倍率でのフレームの間隔（ms）。seconds 秒分進め、使った倍率の一覧を返す
function run(scaler, seconds, cost) {
  const used = new Set();
  for (let t = 0; t < seconds * 1000; ) {
    const interval = cost(scaler.scale());
    used.add(scaler.add(interval));
    t += interval;
  }
  return used;
}

test('full resolution is kept while frames are fast, whatever the refresh rate', () => {
  for (const ms of [16.7, 8.3]) assert.deepEqual([...run(createResolutionScaler(), 30, () => ms)], [1]);
});
test('single long frames do not lower the resolution', () => {
  let i = 0;
  assert.deepEqual([...run(createResolutionScaler(), 30, () => (i++ % 10 === 0 ? 60 : 16.7))], [1]);
});
test('a GPU-bound scene settles at a lower resolution', () => {
  const scaler = createResolutionScaler();
  run(scaler, 15, (s) => Math.max(16.7, 30 * s * s));
  assert.equal(scaler.scale(), 0.7);
});
test('resolution comes back when the load goes away', () => {
  const scaler = createResolutionScaler();
  run(scaler, 15, (s) => Math.max(16.7, 30 * s * s));
  run(scaler, 60, () => 16.7);
  assert.equal(scaler.scale(), 1);
});
test('full resolution is restored when lowering it does not help', () => {
  const scaler = createResolutionScaler();
  run(scaler, 20, () => 33.3);
  assert.equal(scaler.scale(), 1);
});
test('a pause such as a hidden tab is ignored', () => {
  const scaler = createResolutionScaler();
  for (let i = 0; i < 200; i++) scaler.add(1000);
  assert.equal(scaler.scale(), 1);
});
