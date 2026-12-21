import assert from 'node:assert/strict';
import test from 'node:test';
import { ColliderQuery } from '../src/physics/collider-query.js';

const point = (x, y = 1, z = 0) => ({ x, y, z });
const wall = { minX: -0.1, maxX: 0.1, minY: 0, height: 2.5, minZ: -1, maxZ: 1 };

test('a segment through a wall is blocked from either direction, not through its open space', () => {
  const query = new ColliderQuery(() => [wall]);
  assert.equal(query.findOccluder(point(-1), point(1)), wall);
  assert.equal(query.findOccluder(point(1), point(-1)), wall);
  assert.equal(query.findOccluder(point(-1, 1, 1.1), point(1, 1, 1.1)), null);
  assert.equal(query.findOccluder(point(-1, 3), point(1, 3)), null);
  assert.equal(query.findOccluder(point(-1, 1, -1), point(1, 1, -1)), null);
});

test('near surface contact is allowed, unlike reaching the opposite face', () => {
  const query = new ColliderQuery(() => [wall]);
  assert.equal(query.findOccluder(point(-1), point(-0.1)), null);
  assert.equal(query.findOccluder(point(-1), point(0.1)), wall);
  assert.equal(query.findOccluder(point(-1), point(0), { allowTargetInterior: true }), null);
  assert.equal(query.findOccluder(point(-1), point(0)), wall);
});

test('a permitted point inside its target furniture does not excuse a different wall', () => {
  const device = { ...wall, minX: 0.8, maxX: 1.2 };
  const query = new ColliderQuery(() => [device, wall]);
  assert.equal(query.findOccluder(point(-1), point(1), { allowTargetInterior: true }), wall);
  assert.equal(query.findOccluder(point(0.4), point(1), { allowTargetInterior: true }), null);
});

test('an elevated deck only blocks segments that actually intersect it', () => {
  const deck = { minX: -2, maxX: 2, minZ: -2, maxZ: 2, minY: 2.8, height: 3 };
  const query = new ColliderQuery(() => [deck]);
  assert.equal(query.findOccluder(point(-1), point(1)), null);
  assert.equal(query.findOccluder(point(-1, 3.8), point(1, 3.8)), null);
  assert.equal(query.findOccluder(point(0, 1.5), point(0, 3.4)), deck);
});

test('round shapes use their circle, and a hollow centre stays open', () => {
  const ring = { minX: -2, maxX: 2, minZ: -2, maxZ: 2, round: true, inner: 1, minY: 0, height: 2 };
  const query = new ColliderQuery(() => [ring]);
  assert.equal(query.findOccluder(point(-3, 1, 1.95), point(-1.95, 1, 1.95)), null);
  assert.equal(query.findOccluder(point(-0.5), point(0.5)), null);
  assert.equal(query.findOccluder(point(-3), point(1.5), { allowTargetInterior: true }), ring);
  assert.equal(query.findOccluder(point(0), point(1.5), { allowTargetInterior: true }), null);
});

test('a crossing of a zero-thickness wall blocks but contact with it does not', () => {
  const sheet = { ...wall, minX: 0, maxX: 0 };
  const query = new ColliderQuery(() => [sheet]);
  assert.equal(query.findOccluder(point(-1), point(1)), sheet);
  assert.equal(query.findOccluder(point(-1), point(0)), null);
  assert.equal(query.findOccluder(point(0, 1, -0.5), point(0, 1, 0.5)), null);
});

test('the provider is read again for moving objects and non-occluding colliders', () => {
  const moving = { ...wall };
  const query = new ColliderQuery(() => [moving]);
  assert.equal(query.findOccluder(point(-1), point(1)), moving);
  moving.blocksInteraction = false;
  assert.equal(query.findOccluder(point(-1), point(1)), null);
  moving.blocksInteraction = true;
  moving.minZ = 2;
  moving.maxZ = 3;
  assert.equal(query.findOccluder(point(-1), point(1)), null);
});
