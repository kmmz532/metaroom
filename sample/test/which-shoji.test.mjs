import test from 'node:test';
import assert from 'node:assert/strict';
import { CRESTS, DOOR_WIDTH, DOOR_X, ROOM_DEPTH, ROOM_WIDTH, ROOMS, SHOJI_BOUNDS, SHOJI_ORIGIN, SPAWN, ENTRY, EXIT, correctDoor, partitionSpans, roomAt, roomCentre, threshold } from '../rooms/which-shoji/layout.js';
import { RYOKAN_SITE } from '../rooms/garden/ryokan-site.js';
import { HOTEL_SITE } from '../rooms/garden/hotel-site.js';
import { GARDEN, GARDEN_BOUNDS, PLACES, GARDEN_PATHS, pathContains } from '../rooms/garden/layout.js';

test('each prototype room has three different crests and exactly one solution', () => {
  for (const room of ROOMS) {
    assert.deepEqual([...room.crests].sort(), [...CRESTS].sort());
    assert.equal(room.crests.filter((_, i) => correctDoor(room, i)).length, 1);
  }
});
test('room partitions leave only the intended shoji openings', () => {
  const spans = partitionSpans();
  assert.equal(spans[0][0], -ROOM_WIDTH / 2);
  assert.equal(spans.at(-1)[1], ROOM_WIDTH / 2);
  assert.ok(spans.every(([a, b]) => b > a));
  for (const [i, x] of DOOR_X.entries()) {
    assert.equal(spans[i][1], x - DOOR_WIDTH / 2);
    assert.equal(spans[i + 1][0], x + DOOR_WIDTH / 2);
  }
});
test('rooms and portals have valid distinct world positions', () => {
  for (let i = 0; i <= ROOMS.length; i++) {
    assert.equal(roomAt(roomCentre(i)), i);
    assert.equal(roomAt(threshold(i) + .01), i);
    if (i < ROOMS.length) assert.equal(roomAt(threshold(i) - .01), i + 1);
  }
  for (const p of [SPAWN, ENTRY, EXIT]) {
    assert.ok(p.x > SHOJI_BOUNDS.minX && p.x < SHOJI_BOUNDS.maxX);
    assert.ok(p.z > SHOJI_BOUNDS.minZ && p.z < SHOJI_BOUNDS.maxZ);
  }
  assert.equal(roomAt(SPAWN.z - SHOJI_ORIGIN.z), 0);
  assert.equal(roomAt(EXIT.z - SHOJI_ORIGIN.z), ROOMS.length);
  assert.ok(Math.abs(SHOJI_BOUNDS.maxZ - SHOJI_BOUNDS.minZ - ROOM_DEPTH * (ROOMS.length + 1)) < 1e-9);
});
test('ryokan sits beside hotel inside the garden with a paved accessible forecourt', () => {
  assert.ok(RYOKAN_SITE.x - RYOKAN_SITE.width / 2 > HOTEL_SITE.x + 10.5);
  assert.ok(GARDEN.x + RYOKAN_SITE.x + RYOKAN_SITE.width / 2 < GARDEN_BOUNDS.maxX);
  assert.ok(GARDEN.z + RYOKAN_SITE.z - RYOKAN_SITE.depth / 2 > GARDEN_BOUNDS.minZ);
  assert.ok(GARDEN_PATHS.some(path => pathContains(path, PLACES.ryokan.x, PLACES.ryokan.z)));
});
