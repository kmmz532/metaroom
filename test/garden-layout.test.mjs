import test from 'node:test';
import assert from 'node:assert/strict';
import { curvePoints, pathContains, walkwayConflicts, unreachableDestinations, narrowWalkways } from '../sample/rooms/garden/layout.js';

const origin = { x: 0, z: -40 };
const straight = { id: 'walk', kind: 'curve', width: 4, points: [[0, -10], [0, 10]] };
const ring = { id: 'ring', kind: 'ring', x: 0, z: 0, radius: 10, width: 2 };

test('a curve passes through its control points', () => {
  const points = curvePoints([[0, 0], [4, 2], [8, 0]], 0.5);
  for (const [x, z] of [[0, 0], [4, 2], [8, 0]]) assert.ok(points.some(p => Math.hypot(p[0] - x, p[1] - z) < 1e-9));
});

test('paths contain points by shape', () => {
  assert.ok(pathContains(ring, 10, 0));
  assert.ok(!pathContains(ring, 0, 0));
  assert.ok(pathContains({ kind: 'disc', x: 1, z: 1, radius: 2 }, 2, 2));
  assert.ok(pathContains(straight, 1.9, 5));
  assert.ok(!pathContains(straight, 2.5, 5));
  assert.ok(pathContains(straight, 2.5, 5, 1));
});

test('detects an obstacle on a walk and on a ring', () => {
  const box = { minX: -1, maxX: 1, minZ: -41, maxZ: -39 };
  assert.deepEqual(walkwayConflicts([box], origin, 0.3, [straight, ring]).map(hit => hit.path), ['walk']);
  const onRing = { minX: 9.5, maxX: 10.5, minZ: -40.5, maxZ: -39.5 };
  assert.deepEqual(walkwayConflicts([onRing], origin, 0.3, [straight, ring]).map(hit => hit.path), ['ring']);
});

test('allows an obstacle outside walks and reports clearance', () => {
  assert.deepEqual(walkwayConflicts([{ minX: 5, maxX: 6, minZ: -41, maxZ: -39 }], origin, 0.3, [straight]), []);
  assert.equal(walkwayConflicts([{ minX: 2.1, maxX: 3, minZ: -41, maxZ: -39 }], origin, 0.3, [straight]).length, 1);
});

test('detects a destination isolated by a full-width wall', () => {
  const bounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
  const wall = { minX: 4.8, maxX: 5.2, minZ: 0, maxZ: 10 };
  assert.deepEqual(unreachableDestinations([wall], bounds, { x: 2, z: 5 }, [{ id: 'far', x: 8, z: 5 }]), ['far']);
  assert.deepEqual(unreachableDestinations([{ ...wall, maxZ: 6 }], bounds, { x: 2, z: 5 }, [{ id: 'far', x: 8, z: 5 }]), []);
});

test('allows minor edge encroachment but rejects narrow or blocked walks', () => {
  const edge = { minX: 1.2, maxX: 3, minZ: -41, maxZ: -39 };
  assert.deepEqual(narrowWalkways([edge], origin, 1.2, [straight]), []);
  const wall = { ...edge, minX: -1.5 };
  assert.equal(narrowWalkways([wall], origin, 1.2, [straight])[0].path, 'walk');
  assert.equal(narrowWalkways([{ ...wall, minX: -2.5 }], origin, 1.2, [straight])[0].width, 0);
});
