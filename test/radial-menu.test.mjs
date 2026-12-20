import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeRadialRangeValue } from '../src/ui/radial-menu.js';

test('円形レンジの値を範囲内に丸め、step の刻みに揃える', () => {
  const range = { min: 0.6, max: 1.5, step: 0.001 };
  assert.equal(normalizeRadialRangeValue(0.8004, range), 0.8);
  assert.equal(normalizeRadialRangeValue(0.1, range), 0.6);
  assert.equal(normalizeRadialRangeValue(2, range), 1.5);
});

test('step を省略した円形レンジは100段階にし、不正な設定は拒否する', () => {
  assert.equal(normalizeRadialRangeValue(0.426, { min: 0, max: 1 }), 0.43);
  assert.equal(normalizeRadialRangeValue(0.5, { min: 1, max: 1 }), null);
  assert.equal(normalizeRadialRangeValue(0.5, { min: 0, max: 1, step: 0 }), null);
});
