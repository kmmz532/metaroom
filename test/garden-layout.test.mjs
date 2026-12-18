import test from 'node:test';
import assert from 'node:assert/strict';
import { walkwayConflicts, unreachableDestinations, narrowWalkways } from '../sample/rooms/garden/layout.js';

const origin = { x: 0, z: -40 };
test('detects an obstacle on the central walkway', () => {
  const box = { minX: -1, maxX: 1, minZ: -41, maxZ: -39 };
  assert.deepEqual(walkwayConflicts([box], origin).map(hit => hit.path), ['central']);
});
test('allows an obstacle outside reserved corridors', () => {
  assert.deepEqual(walkwayConflicts([{ minX: 5, maxX: 6, minZ: -41, maxZ: -39 }], origin), []);
});
test('detects insufficient clearance beside a walkway', () => {
  assert.equal(walkwayConflicts([{ minX: 2.1, maxX: 3, minZ: -41, maxZ: -39 }], origin).length, 1);
});

test('detects a destination isolated by a full-width wall', () => {
  const bounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
  const wall = { minX: 4.8, maxX: 5.2, minZ: 0, maxZ: 10 };
  assert.deepEqual(unreachableDestinations([wall], bounds, { x: 2, z: 5 }, [{ id: 'far', x: 8, z: 5 }]), ['far']);
  assert.deepEqual(unreachableDestinations([{ ...wall, maxZ: 6 }], bounds, { x: 2, z: 5 }, [{ id: 'far', x: 8, z: 5 }]), []);
});

test('allows minor edge encroachment but rejects narrow or blocked corridors', () => {
  const edge = { minX: 1.8, maxX: 3, minZ: -41, maxZ: -39 };
  assert.equal(walkwayConflicts([edge], origin).length, 1);
  assert.deepEqual(narrowWalkways([edge], origin), []);
  const wall = { ...edge, minX: -1.5 };
  assert.equal(narrowWalkways([wall], origin)[0].path, 'central');
  assert.equal(narrowWalkways([{ ...wall, minX: -2 }], origin)[0].width, 0);
});
