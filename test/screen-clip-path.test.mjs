import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maskClipPath } from '../src/plugins/screen/clip-path.js';

function mask(values) {
  return Uint8Array.from(values.flatMap(value => [value ? 255 : 0, 0, 0, 255]));
}

test('fully occluded screen has an empty clip', () => {
  assert.deepEqual(maskClipPath(mask([0, 0, 0, 0]), 2, 2, 20, 20), {
    clipPath: 'inset(100%)', rectangles: 0
  });
});

test('adjacent rows merge into one rectangle', () => {
  assert.deepEqual(maskClipPath(mask([1, 1, 1, 1]), 2, 2, 20, 20), {
    clipPath: 'path("M0 0H20V20H0Z")', rectangles: 1
  });
});

test('GPU bottom-up rows become CSS top-down coordinates', () => {
  assert.equal(maskClipPath(mask([0, 0, 1, 0]), 2, 2, 20, 20).clipPath,
    'path("M0 0H10V10H0Z")');
});

test('separate visible regions preserve an occluded column', () => {
  assert.deepEqual(maskClipPath(mask([1, 0, 1, 1, 0, 1]), 3, 2, 30, 20), {
    clipPath: 'path("M0 0H10V20H0Z M20 0H30V20H20Z")', rectangles: 2
  });
});

test('cropped mask retains viewport offset', () => {
  assert.equal(maskClipPath(mask([1, 1]), 2, 1, 20, 10, undefined, 30, 40).clipPath,
    'path("M30 40H50V50H30Z")');
});

test('scan bounds exclude unrelated visible pixels', () => {
  assert.equal(maskClipPath(mask([1, 1, 1]), 3, 1, 30, 10,
    { left: 10, right: 20, top: 0, bottom: 10 }).clipPath,
    'path("M10 0H20V10H10Z")');
});
