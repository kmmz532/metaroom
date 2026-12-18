import test from 'node:test';
import assert from 'node:assert/strict';
import { contourClipPath } from '../src/plugins/screen/clip-path.js';

function mask(values) {
  const pixels = new Uint8Array(values.length * 4);
  values.forEach((value, i) => { pixels[i * 4] = value * 255; });
  return pixels;
}

test('empty visibility has no interactive region', () => {
  assert.equal(contourClipPath(mask([0]), 1, 1, 10, 10).clipPath, 'inset(100%)');
});

test('diagonally touching visible cells remain separate', () => {
  assert.equal(contourClipPath(mask([1, 0, 0, 1]), 2, 2, 20, 20).contours, 2);
});

test('enclosed occluder produces an evenodd hole', () => {
  const result = contourClipPath(mask([1, 1, 1, 1, 0, 1, 1, 1, 1]), 3, 3, 30, 30);
  assert.equal(result.contours, 2);
  assert.match(result.clipPath, /^path\(evenodd,/);
});

test('cropped mask coordinates include viewport offsets', () => {
  assert.equal(contourClipPath(mask([1]), 1, 1, 10, 20, 100, 200).clipPath,
    'path(evenodd, "M105 200 L110 210 L105 220 L100 210Z")');
});
