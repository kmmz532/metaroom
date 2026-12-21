import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderPacer, RATES } from '../src/render-pacing.js';

const count = (hz, rate) => {
  const pacer = createRenderPacer();
  let frames = 0;
  for (let i = 0; i < hz; i++) if (pacer.due((i * 1000) / hz, rate)) frames++;
  return frames;
};

test('frame skipping keeps a steady cadence on common displays', () => {
  assert.equal(count(60, 60), 60);
  assert.equal(count(90, 60), 90);
  assert.equal(count(100, 60), 100);
  assert.equal(count(120, 60), 60);
  assert.equal(count(60, 30), 30);
  assert.equal(count(120, 30), 40);
});

test('input or camera motion restores the full rate', () => {
  const pacer = createRenderPacer();
  const matrix = new Array(16).fill(0);
  pacer.watch(matrix, 0);
  assert.equal(pacer.rate(1000), RATES.active);
  assert.equal(pacer.rate(1000, { paused: true }), RATES.idle);
  assert.equal(pacer.rate(100, { paused: true }), RATES.active);
  assert.equal(pacer.rate(5000), RATES.idle);
  assert.equal(pacer.rate(70000), RATES.resting);
  matrix[12] = 0.5;
  pacer.watch(matrix, 70000);
  assert.equal(pacer.rate(70100), RATES.active);
  pacer.watch(matrix, 75000);
  assert.equal(pacer.rate(75000), RATES.idle);
  pacer.touch(75000);
  assert.equal(pacer.rate(75001), RATES.active);
});


test('disabling idle keeps the active rate while preserving explicit frame caps', () => {
  const pacer = createRenderPacer();
  const matrix = new Array(16).fill(0);
  pacer.watch(matrix, 0);
  assert.equal(pacer.rate(70000), RATES.resting);
  assert.equal(pacer.rate(70000, { idleDisabled: true }), RATES.active);
  assert.equal(pacer.rate(70000, { paused: true, idleDisabled: true }), RATES.active);
});
