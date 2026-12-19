import test from 'node:test';
import assert from 'node:assert/strict';
import { createShojiPlan, ROOM_COUNT, ROOM_DEPTH, SHOJI_ORIGIN, roomCentre } from '../rooms/which-shoji/layout.js';
import { createShojiRun } from '../plugins/which-shoji/game.js';
import { createShojiSpatialMap } from '../rooms/which-shoji/spatial.js';

const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < 1e-7;
const overlaps = (a, b) => Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > 1e-6 &&
  Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > 1e-6;

test('every true Shoji doorway connects two non-overlapping rooms across a physical threshold', () => {
  const layouts = new Set();
  for (let seed = 0; seed < 100; seed++) {
    const plan = createShojiPlan(seed), map = createShojiSpatialMap(plan);
    assert.equal(map.rooms.length, ROOM_COUNT + 1);
    assert.ok(map.rooms.filter(r => r.bend).length >= 4);
    assert.ok(new Set(map.rooms.map(r => (r.quarter % 4 + 4) % 4)).size >= 2);
    layouts.add(map.rooms.map(r => r.bend).join());
    for (let i = 0; i < ROOM_COUNT; i++) {
      const door = map.doorLocal(i, plan[i].crests.indexOf(plan[i].clue));
      assert.ok(near(map.point(i, door.x, door.z), map.entry(i + 1)));
      const inside = map.point(i, door.x - (door.side || 0) * .35, door.z + (door.side ? 0 : .35));
      const outside = map.point(i, door.x + (door.side || 0) * .35, door.z - (door.side ? 0 : .35));
      assert.equal(map.locate(inside), i, 'inside ' + seed + ':' + i);
      assert.equal(map.locate(outside), i + 1, 'outside ' + seed + ':' + i);
      assert.equal(map.locate(map.spawn(i)), i);
      for (let j = i + 1; j <= ROOM_COUNT; j++) assert.equal(overlaps(map.boxes[i], map.boxes[j]), false);
    }
    assert.equal(map.locate(map.exitAnchor), ROOM_COUNT);
  }
  assert.ok(layouts.size > 1, 'seed changes direction choices');
});

test('rotated furniture targets, bounding boxes, floor coordinates and chase progress agree', () => {
  const map = createShojiSpatialMap(createShojiPlan(42));
  const index = map.rooms.findIndex(r => Math.abs(r.quarter % 2) === 1 && !r.bend);
  assert.ok(index > 0);
  const canonical = { x: SHOJI_ORIGIN.x + 1.4, z: SHOJI_ORIGIN.z + roomCentre(index) - .5 };
  const at = map.canonical(index, canonical);
  assert.ok(near(at, map.point(index, 1.4, -.5)));
  assert.ok(near(map.local(index, at), { x: 1.4, z: -.5 }));
  const box = map.transformBox(index, { minX: canonical.x - .6, maxX: canonical.x + .6,
    minZ: canonical.z - .2, maxZ: canonical.z + .2, topY: .7 });
  assert.ok(Math.abs(box.maxX - box.minX - .4) < 1e-7);
  assert.ok(Math.abs(box.maxZ - box.minZ - 1.2) < 1e-7);
  assert.equal(box.topY, .7);
  assert.ok(map.progress(index, map.point(index, 0, -2)) > map.progress(index, map.point(index, 0, 2)));
  assert.ok(Math.abs(map.progress(index, map.point(index, 0, -ROOM_DEPTH / 2)) - 1) < 1e-7);
});

test('ordinary visitor rooms occasionally dim without a threat or blocked exit', () => {
  let found = 0;
  for (let seed = 0; seed < 30; seed++) {
    const plan = createShojiPlan(seed);
    for (const [room, item] of plan.entries()) {
      if (!item.unease) continue;
      found++;
      assert.equal(item.threat, null);
      assert.equal(item.mode, 'passage');
      assert.notEqual(room % 10, 0);
      const run = createShojiRun(seed, room);
      run.visit(room);
      assert.equal(run.isDimmed(room), true);
      assert.equal(run.encounter, null);
      assert.equal(run.canOpen(room), true);
      run.tick(4, { room });
      assert.equal(run.isDimmed(room), false);
    }
  }
  assert.ok(found > 0);
});
