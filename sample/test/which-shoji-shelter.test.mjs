import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shojiShelterLayout, requiresCover, shojiShelterContains, tableShelter } from '../rooms/which-shoji/shelter-layout.js';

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


test('a closet reserves the complete enclosure and falls back to an open alcove if obstructed', () => {
  const valid = shojiShelterLayout([], 1, true);
  assert.equal(valid[0].kind, 'closet');
  const shelf = { minX: 3.41, maxX: 3.78, minZ: 3.17, maxZ: 3.45 };
  const blocked = shojiShelterLayout([shelf], 1, true);
  assert.equal(blocked[0].kind, 'alcove');
  assert.equal(blocked.find(s => s.side === -1).kind, 'screen');
});

test('covered furniture requires an explicit hide state and matching position', () => {
  for (const spot of [tableShelter(2.75, .2), { kind: 'closet', x: 3.02, z: 2.74, targetX: 1.86, targetZ: 2.74,
    minX: 2.38, maxX: 3.66, minZ: 2.36, maxZ: 3.12 }]) {
    const shelter = { ...spot, room: 4, bounds: spot };
    assert.equal(requiresCover(shelter), true);
    assert.equal(shojiShelterContains(shelter, 4, { x: spot.x, z: spot.z, y: 0 }), false);
    assert.equal(shojiShelterContains(shelter, 4, { x: spot.x, z: spot.z, y: 0 }, true), true);
    assert.equal(shojiShelterContains(shelter, 4, { x: spot.targetX, z: spot.targetZ, y: 0 }, true), false);
  }
});
