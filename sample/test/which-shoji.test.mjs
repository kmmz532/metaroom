import test from 'node:test';
import assert from 'node:assert/strict';
import { CRESTS, CHECKPOINTS, ROOM_COUNT, DOOR_WIDTH, DOOR_X, ROOM_DEPTH, ROOM_WIDTH, ROOMS, SHOJI_BOUNDS, SHOJI_ORIGIN, SPAWN, ENTRY, EXIT, correctDoor, partitionSpans, roomAt, roomCentre, threshold, roomWindow, createShojiPlan, roomNumber, surfaceAt } from '../rooms/which-shoji/layout.js';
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

import { createShojiRun } from '../plugins/which-shoji/game.js';
import { createCheckpointStore } from '../plugins/night-hotel/api/index.js';

test('100 numbered rooms have repeatable seed-dependent solutions', () => {
  assert.equal(ROOM_COUNT, 100);
  assert.equal(roomNumber(0), '001');
  assert.equal(roomNumber(99), '100');
  const a = createShojiPlan(483), b = createShojiPlan(484);
  assert.equal(a.length, 100);
  assert.deepEqual(a, createShojiPlan(483));
  assert.notDeepEqual(a, b);
  assert.ok(a.every(room => room.crests.filter(crest => crest === room.clue).length === 1));
});
test('a moving room window keeps at most four nearby rooms and honors checkpoint start', () => {
  assert.deepEqual(roomWindow(0), [0, 1]);
  for (let i = 0; i <= ROOM_COUNT; i++) {
    const window = roomWindow(i);
    assert.ok(window.length <= 4 && window.includes(i));
    assert.ok(window.every(n => n >= 0 && n <= ROOM_COUNT));
  }
  assert.deepEqual(roomWindow(90, 90), [90, 91]);
  assert.deepEqual(roomWindow(100), [98, 99, 100]);
});
test('a run only progresses through correct sequential doors or a reached starting checkpoint', () => {
  const run = createShojiRun(27);
  assert.equal(run.select(1, 0), null);
  for (let i = 0; i < ROOM_COUNT; i++) {
    const answer = run.plan[i].crests.indexOf(run.plan[i].clue);
    assert.equal(run.select(i, (answer + 1) % 3), 'wrong');
    assert.equal(run.next, i);
    assert.equal(run.select(i, answer), 'correct');
    assert.equal(run.select(i, answer), null);
  }
  assert.equal(run.mistakes, 100);
  assert.equal(run.ready, true);
  assert.equal(run.finish(), true);
  assert.equal(run.finish(), false);
  const resumed = createShojiRun(27, 90);
  assert.equal(resumed.next, 90);
  assert.deepEqual(resumed.plan, run.plan);
  assert.equal(resumed.select(89, 0), null);
});
test('checkpoint namespaces stay independent even with equal room numbers', () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  const inn = createCheckpointStore('inn', CHECKPOINTS), hotel = createCheckpointStore('hotel', [11, 21]);
  assert.equal(inn.save(storage, 91, 123), true);
  assert.equal(inn.save(storage, 12, 456), false);
  assert.equal(hotel.save(storage, 11, 789), true);
  assert.deepEqual(inn.load(storage), { 91: 123 });
  assert.deepEqual(hotel.load(storage), { 11: 789 });
});
test('tatami, bath stone and wooden corridor footsteps follow the floor', () => {
  assert.equal(surfaceAt(0, 0, roomCentre(0)), 'carpet');
  assert.equal(surfaceAt(4, 0, roomCentre(0)), 'wood');
  assert.equal(surfaceAt(0, 0, roomCentre(4)), 'wood');
  assert.equal(surfaceAt(0, 0, roomCentre(6)), 'stone');
});
