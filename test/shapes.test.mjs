import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bevelledBox, cushionGeometry } from '../src/shapes.js';

// Every edge is used once in each direction when a closed surface faces outwards; volume gives the sign.
function surface(geometry) {
  const { position, normal } = geometry.attributes;
  const key = (i) => [position.getX(i), position.getY(i), position.getZ(i)].map((v) => Math.round(v * 1e5)).join();
  const edges = new Map();
  const [a, b, c, n] = Array.from({ length: 4 }, () => new THREE.Vector3());
  let volume = 0;
  let against = 0;
  for (let t = 0; t < geometry.index.count; t += 3) {
    const ids = [0, 1, 2].map((k) => geometry.index.getX(t + k));
    [a, b, c].forEach((v, k) => { v.fromBufferAttribute(position, ids[k]); });
    volume += a.dot(b.clone().cross(c)) / 6;
    const keys = ids.map(key);
    if (new Set(keys).size < 3) continue;
    const flat = b.clone().sub(a).cross(c.clone().sub(a));
    if (flat.dot(n.fromBufferAttribute(normal, ids[0])) < 0) against++;
    for (let k = 0; k < 3; k++) {
      const edge = `${keys[k]}|${keys[(k + 1) % 3]}`;
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  const open = [...edges].filter(([edge, uses]) => edges.get(edge.split('|').reverse().join('|')) !== uses);
  return { volume, against, open: open.length };
}

test('bevelled boxes are closed, face outwards and keep the size and vertex count of a box', () => {
  const geometry = bevelledBox(1, 0.4, 0.2, 0.02);
  const { volume, against, open } = surface(geometry);
  assert.equal(open, 0);
  assert.equal(against, 0);
  assert.ok(volume > 0.078 && volume < 0.08);
  assert.equal(geometry.attributes.position.count, 24);
  geometry.computeBoundingBox();
  assert.deepEqual(geometry.boundingBox.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(6)), [1, 0.4, 0.2]);
});

test('cushions are closed, face outwards and swell on their two large faces', () => {
  for (const size of [[1, 0.16, 0.7], [0.4, 0.4, 0.1]]) {
    const geometry = cushionGeometry(...size, { radius: 0.04, crown: 0.03 });
    const { volume, against, open } = surface(geometry);
    assert.equal(open, 0);
    assert.equal(against, 0);
    assert.ok(volume > 0);
    geometry.computeBoundingBox();
    const thin = size.indexOf(Math.min(...size));
    assert.ok(Math.abs(geometry.boundingBox.max.getComponent(thin) - (size[thin] / 2 + 0.03)) < 1e-6);
  }
});
