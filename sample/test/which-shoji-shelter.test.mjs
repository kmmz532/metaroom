import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shojiShelterLayout } from '../rooms/which-shoji/shelter-layout.js';

test('regular and danger rooms can offer two distinct rear hiding spots', () => {
  const spots = shojiShelterLayout([], -1);
  assert.equal(spots.length, 2);
  assert.deepEqual(spots.map(s => s.kind), ['screen', 'alcove']);
  for (const spot of spots) {
    assert.ok(Math.abs(spot.targetX) < Math.abs(spot.x) - .74);
    assert.ok(spot.z > spot.screenZ + .5 && spot.z < 3.25);
  }
});

test('shelter placement moves beyond furniture and avoids obstructed entrances', () => {
  const spots = shojiShelterLayout([
    { minX: 2, maxX: 3.9, minZ: -2.15, maxZ: 2.15 },
    { minX: -3.5, maxX: -1.5, minZ: 2.55, maxZ: 3.4 }
  ], 1);
  assert.equal(spots.length, 1);
  assert.equal(spots[0].side, 1);
  assert.ok(spots[0].screenZ > 2.15);
});
