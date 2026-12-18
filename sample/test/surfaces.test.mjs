import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { bevelledBox, cushionGeometry, turnedGeometry } from '../../src/shapes.js';
import { slopeUV, surfaceUV } from '../rooms/surfaces.js';

const tiled = (tile, grain) => ({ userData: { surface: { kind: 'test', tile, grain } } });
// The span of the UVs over the vertices that pass.
function span(geometry, pass = () => true) {
  const { uv } = geometry.attributes;
  const box = new THREE.Box2();
  for (let i = 0; i < uv.count; i++) if (pass(i)) box.expandByPoint(new THREE.Vector2(uv.getX(i), uv.getY(i)));
  return box.getSize(new THREE.Vector2()).toArray().map((v) => Math.round(v * 1000) / 1000);
}

test('every box shows a surface at the same scale, with the grain along its longer side', () => {
  const front = (i) => i >= 16 && i < 20;
  assert.deepEqual(span(surfaceUV(bevelledBox(2, 1, 0.5), tiled([0.5, 0.5])), front), [4, 2]);
  assert.deepEqual(span(surfaceUV(bevelledBox(2, 0.5, 0.5), tiled([1, 0.25], true)), front), [2, 2]);
  assert.deepEqual(span(surfaceUV(bevelledBox(0.5, 2, 0.5), tiled([1, 0.25], true)), front), [2, 2]);
});

test('turned parts close the pattern, and cushions and roofs keep real sizes', () => {
  const ring = surfaceUV(turnedGeometry([[1, 0], [1, 0.5], [0.5, 0.5]], 32), tiled([0.5, 0.5]));
  assert.deepEqual(span(ring), [13, 2]);
  const [u] = span(surfaceUV(cushionGeometry(1, 0.2, 1), tiled([0.1, 0.1])));
  assert.ok(Math.abs(u - 10) < 0.5);
  const roof = slopeUV(new THREE.CylinderGeometry(0.15, 4.1, 1.25, 4), 2);
  assert.equal(roof.index.count, roof.attributes.position.count);
  assert.ok([...roof.attributes.uv.array].every(Number.isFinite));
});
