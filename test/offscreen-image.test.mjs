import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { toImagePixels } from '../src/offscreen-image.js';

test('flips rows, removes premultiplied alpha and converts to sRGB', () => {
  const half = (values) => values.map((value) => THREE.DataUtils.toHalfFloat(value));
  // Bottom row first: white, then half-covered white above it
  const pixels = toImagePixels(new Uint16Array([...half([1, 1, 1, 1]), ...half([0.5, 0.5, 0.5, 0.5])]), 1, 2);
  assert.deepEqual([...pixels.slice(4)], [255, 255, 255, 255]);
  assert.deepEqual([...pixels.slice(0, 3)], [255, 255, 255]);
  assert.ok(Math.abs(pixels[3] - 128) <= 1);
});
