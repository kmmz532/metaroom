import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS, chapterAt, CRESTS, EXTRA_CRESTS, CHECKPOINTS, ROOM_COUNT, DOOR_WIDTH, DOOR_X, doorPositions, doorWidth, roomKanji, ROOM_DEPTH, ROOM_WIDTH, ROOMS, SHOJI_BOUNDS, SHOJI_ORIGIN, SPAWN, ENTRY, EXIT, correctDoor, partitionSpans, roomAt, roomCentre, threshold, roomWindow, createShojiPlan, roomNumber, surfaceAt } from '../rooms/which-shoji/layout.js';
import { RYOKAN_SITE } from '../rooms/garden/ryokan-site.js';
import { HOTEL_SITE } from '../rooms/garden/hotel-site.js';
import { GARDEN, GARDEN_BOUNDS, PLACES, GARDEN_PATHS, pathContains } from '../rooms/garden/layout.js';

test('each room has distinct crests and exactly one final exit', () => {
  for (const room of ROOMS) {
    assert.deepEqual([...room.crests].sort(), (room.crests.length === 5 ? [...CRESTS, ...EXTRA_CRESTS] : [...CRESTS]).sort());
    assert.equal(new Set(room.order).size, room.order.length);
    assert.equal(room.order.at(-1), room.clue);
    assert.equal(room.crests.filter((_, i) => correctDoor(room, i)).length, room.anyDoor ? 3 : 1);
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

import { createShojiRun, shojiCheckpoints, encounterTimes } from '../plugins/which-shoji/game.js';
import { createCheckpointStore, wrongDoorPenalty } from '../plugins/night-hotel/api/index.js';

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
    run.visit(i);
    let steps = 0;
    while (run.encounter && run.encounter.phase !== 'chase' && steps++ < 40) run.tick(.5, { room: i, hidden: true, speed: 0, progress: .9 });
    assert.ok(steps < 40);
    const answer = run.plan[i].crests.indexOf(run.plan[i].clue);
    if (run.plan[i].mode === 'key') {
      assert.equal(run.select(i, answer), 'locked');
      assert.equal(run.search(i, run.plan[i].keySlot), 'key');
    }
    const plan = run.plan[i];
    const wrong = plan.crests.findIndex(crest => !plan.order.includes(crest));
    if (!plan.anyDoor) assert.equal(run.select(i, wrong), 'wrong');
    assert.equal(run.next, i);
    run.tick(2.3, { room: i, hidden: true, speed: 0, progress: .9 });
    for (const crest of plan.order.slice(0, -1)) {
      assert.equal(run.select(i, plan.crests.indexOf(crest)), 'seal');
      assert.equal(run.next, i);
    }
    assert.equal(run.select(i, answer), 'correct');
    assert.equal(run.select(i, answer), null);
    run.tick(.1, { room: i + 1, hidden: true, speed: 0, progress: .9 });
  }
  assert.equal(run.mistakes, 99);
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

test('five twenty-room wings introduce visible, uniquely solvable missing-crest puzzles', () => {
  assert.equal(CHAPTERS.length, 5);
  assert.deepEqual([0, 20, 40, 60, 80, 100].map(index => chapterAt(index).id),
    ['front', 'garden', 'old', 'bath', 'sealed', 'sealed']);
  assert.equal(new Set(ROOMS.map(room => room.name)).size, 10);
  for (const seed of [0, 1, 73, 0xffffffff]) {
    for (const [i, room] of createShojiPlan(seed).entries()) {
      if (room.rule === 'sequence') {
        assert.deepEqual(room.order, room.clues);
        assert.ok(room.order.length >= 2 && room.order.length <= 3);
        assert.equal(room.order.at(-1), room.clue);
      } else {
        const candidates = room.crests.filter(crest =>
          room.rule === 'missing' ? !room.clues.includes(crest) : room.clues.includes(crest));
        assert.deepEqual(candidates, [room.clue]);
        assert.equal(room.clues.length, room.rule === 'missing' ? 2 : 1);
      }
      if (i < 12) assert.equal(room.rule, 'match');
    }
  }
  const countMissing = rooms => rooms.filter(room => room.rule === 'missing').length;
  assert.ok(countMissing(ROOMS.slice(40, 60)) > 0);
  assert.ok(countMissing(ROOMS.slice(80)) > 0);
  assert.equal(CHAPTERS[0].presence, 'figure');
  assert.equal(CHAPTERS[2].presence, 'hands');
  assert.equal(CHAPTERS[4].presence, 'mask');
});

test('previous checkpoint seeds retain the correct crest and wall; wide rooms may change its position', () => {
  for (const seed of [0, 73, 0xffffffff]) {
    let state = seed >>> 0;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    for (const room of createShojiPlan(seed)) {
      const crests = [...CRESTS];
      for (let i = crests.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [crests[i], crests[j]] = [crests[j], crests[i]];
      }
      // The reception's doors all lead on, and its aligned door is the middle one.
      if (room.anyDoor) assert.equal(room.crests[1], room.clue);
      else if (room.crests.length === 3) assert.deepEqual(room.crests, crests);
      else assert.ok(crests.every(crest => room.crests.includes(crest)));
      assert.equal(room.clue, crests[Math.floor(random() * crests.length)]);
      assert.equal(room.clueSide, random() < .5 ? -1 : 1);
    }
  }
});

test('normal rooms, key searches and puzzles coexist with safe checkpoints', () => {
  for (const seed of [0, 73, 1736]) {
    const plan = createShojiPlan(seed);
    assert.deepEqual(plan.slice(0, 3).map(room => room.mode), ['passage', 'key', 'puzzle']);
    for (const mode of ['passage', 'key', 'puzzle']) assert.ok(plan.filter(r => r.mode === mode).length >= 12);
    for (const room of CHECKPOINTS) {
      assert.equal(plan[room - 1].threat, room === 51 ? 'chase' : null);
      assert.equal(plan[room - 1].mode, 'passage');
    }
    assert.equal(plan.filter(room => room.threat === 'chase').length, 11);
  }
  const run = createShojiRun(32, 1), plan = run.plan[1], door = plan.crests.indexOf(plan.clue);
  assert.equal(run.select(1, door), 'locked');
  const empty = (plan.keySlot + 1) % 3;
  assert.equal(run.search(1, empty), 'empty');
  assert.equal(run.search(1, empty), null);
  assert.equal(run.search(1, plan.keySlot), 'key');
  assert.equal(run.keys, 1);
  assert.equal(run.select(1, door), 'correct');
});

test('procession and echo require hiding for the full encounter; failures prevent further progress', () => {
  const exposed = createShojiRun(1, 3);
  exposed.visit(3);
  assert.equal(exposed.encounter.kind, 'procession');
  exposed.tick(7, { room: 3 });
  exposed.tick(.1, { room: 3 });
  assert.deepEqual(exposed.failure, { room: 3, reason: 'procession' });
  assert.equal(exposed.select(3, 0), null);
  const safe = createShojiRun(1, 3);
  safe.visit(3); safe.tick(7, { room: 3, hidden: true });
  safe.tick(2.6, { room: 3, hidden: true });
  assert.equal(safe.encounter, null); assert.equal(safe.survived, 1);
  const echo = createShojiRun(1, 99);
  echo.visit(99); echo.tick(7, { room: 99, hidden: true });
  echo.tick(2.6, { room: 99, hidden: true }); assert.equal(echo.encounter.phase, 'gap');
  echo.tick(encounterTimes.gap, { room: 99, hidden: true }); assert.equal(echo.encounter.pass, 1);
  echo.tick(.1, { room: 99, hidden: false });
  assert.equal(echo.failure.reason, 'echo');
});
test('listener punishes movement, while a chase can be escaped through the numbered door', () => {
  const plan = createShojiPlan(1), room = plan.findIndex(r => r.threat === 'listener');
  assert.ok(room >= 0);
  const caught = createShojiRun(1, room); caught.visit(room);
  caught.tick(7, { room, speed: 0 }); caught.tick(.1, { room, speed: 2 });
  assert.equal(caught.failure.reason, 'listener');
  const quiet = createShojiRun(1, room); quiet.visit(room);
  quiet.tick(7, { room, speed: 0 }); quiet.tick(2.6, { room, speed: 0 });
  assert.equal(quiet.survived, 1);
  const chase = createShojiRun(1, 33); chase.visit(33);
  chase.tick(2.5, { room: 33, progress: .4 });
  const answer = chase.plan[33].crests.indexOf(chase.plan[33].clue);
  assert.equal(chase.select(33, answer), 'correct');
  chase.tick(.1, { room: 34, progress: .25 });
  assert.equal(chase.survived, 1);
  assert.equal(chase.encounter.room, 34);
  const slow = createShojiRun(1, 33); slow.visit(33);
  slow.tick(2.5, { room: 33, progress: .2 }); slow.tick(5, { room: 33, progress: .2 });
  assert.equal(slow.failure.reason, 'chase');
});

test('the latest reached checkpoint persists within a failed run for retry', () => {
  const run = createShojiRun(73, 10);
  run.visit(10);
  assert.equal(run.checkpoint, 10);
  assert.equal(run.plan[10].threat, null);
  const resumed = createShojiRun(run.seed, run.checkpoint);
  assert.equal(resumed.next, 10);
  assert.deepEqual(resumed.plan, run.plan);
});

test('Japanese plaques, five-door partitions and ordered seals are consistent', () => {
  assert.equal(roomKanji(0), '壱');
  assert.equal(roomKanji(9), '拾');
  assert.equal(roomKanji(24), '弐拾伍');
  assert.equal(roomKanji(50), '伍拾壱');
  assert.equal(roomKanji(99), '百');
  const game = createShojiRun(73, 62), plan = game.plan[62];
  assert.equal(plan.crests.length, 5);
  assert.equal(plan.order.length, 3);
  const positions = doorPositions(plan), width = doorWidth(plan);
  const spans = partitionSpans(positions, width);
  assert.equal(spans.length, 6);
  for (const [i, x] of positions.entries()) {
    assert.equal(spans[i][1], x - width / 2);
    assert.equal(spans[i + 1][0], x + width / 2);
  }
  const first = plan.crests.indexOf(plan.order[0]), last = plan.crests.indexOf(plan.clue);
  assert.equal(game.select(62, first), 'seal');
  assert.equal(game.isSelected(62, first), true);
  assert.equal(game.select(62, first), null);
  assert.equal(game.select(62, last), 'wrong');
  assert.equal(game.sequenceStep(62), 0);
  assert.equal(game.isSelected(62, first), false);
  assert.equal(game.isDimmed(62), true);
  assert.equal(game.select(62, first), null);
  game.tick(2.3, { room: 62 });
  assert.equal(game.select(62, first), 'seal');
  assert.equal(game.select(62, plan.crests.indexOf(plan.order[1])), 'seal');
  assert.equal(game.select(62, last), 'correct');
  assert.equal(game.next, 63);
});
test('hard mode shares the hotel probabilities, timings and independent checkpoints', () => {
  assert.deepEqual([.01, .1, .69, .7, .99].map(wrongDoorPenalty), ['eliminated', 'fright', 'fright', 'blackout', 'blackout']);
  assert.deepEqual(shojiCheckpoints('hard'), [21, 51, 81]);
  assert.deepEqual(shojiCheckpoints('classic'), CHECKPOINTS);
  for (const [roll, penalty] of [[.01, 'eliminated'], [.50, 'fright'], [.99, 'blackout']]) {
    const game = createShojiRun(73, 12, 'hard', () => roll);
    const plan = game.plan[12], wrong = plan.crests.findIndex(crest => !plan.order.includes(crest));
    assert.equal(game.select(12, wrong), 'wrong');
    assert.equal(game.penalty, penalty);
    if (penalty === 'eliminated') assert.equal(game.failure.reason, 'wrong-door');
    if (penalty === 'blackout') {
      assert.equal(game.isBlackout(12), true);
      // Isolate blackout behavior from any encounter that visiting this seeded room starts.
      assert.equal(game.applySnapshot({ ...game.snapshot(), encounter: null, cooldown: 0 }), true);
      assert.equal(game.canOpen(12), true);
      assert.equal(game.restoreLight(12), true);
      assert.equal(game.isBlackout(12), false);
      assert.equal(game.canOpen(12), true);
    }
  }
  const hard = createShojiRun(73, 3, 'hard'); hard.visit(3);
  assert.equal(hard.encounter.duration, 5);
  const normal = createShojiRun(73, 3); normal.visit(3);
  assert.equal(normal.encounter.duration, 7);
  assert.deepEqual(hard.plan, normal.plan);
});
test('an amulet protects exactly once, and the 051 chase is a retry checkpoint', () => {
  const game = createShojiRun(73, 10, 'hard', () => .01);
  assert.equal(game.collectCharm(10), true);
  assert.equal(game.collectCharm(10), false);
  const door = game.plan[10].crests.indexOf(game.plan[10].clue);
  assert.equal(game.select(10, door), 'correct');
  const wrong = game.plan[11].crests.findIndex(crest => !game.plan[11].order.includes(crest));
  assert.equal(game.select(11, wrong), 'wrong');
  assert.equal(game.penalty, 'warded');
  assert.equal(game.charm, false); assert.equal(game.failure, null); assert.equal(game.wards, 1);
  game.tick(2.3, { room: 11 });
  assert.equal(game.select(11, wrong), 'wrong');
  assert.equal(game.failure.reason, 'wrong-door');
  for (const difficulty of ['classic', 'hard']) {
    const chase = createShojiRun(73, 50, difficulty);
    chase.visit(50);
    assert.equal(chase.checkpoint, 50);
    assert.equal(chase.encounter.kind, 'chase');
  }
});

test('all 100 rooms remain clearable in Hard including multi-pass and 051 pursuit', () => {
  const run = createShojiRun(179, 0, 'hard', () => .99);
  for (let room = 0; room < ROOM_COUNT; room++) {
    run.visit(room);
    let steps = 0;
    while (run.encounter && run.encounter.phase !== 'chase' && steps++ < 60) {
      run.tick(.5, { room, hidden: true, speed: 0, progress: .95 });
    }
    assert.ok(steps < 60);
    const plan = run.plan[room];
    if (plan.mode === 'key') assert.equal(run.search(room, plan.keySlot), 'key');
    for (const [i, crest] of plan.order.entries()) {
      assert.equal(run.select(room, plan.crests.indexOf(crest)), i === plan.order.length - 1 ? 'correct' : 'seal');
    }
    run.tick(.1, { room: room + 1, hidden: true, speed: 0, progress: .95 });
    assert.equal(run.failure, null);
  }
  assert.equal(run.checkpoint, 80);
  assert.equal(run.finish(), true);
});

test('central pursuit continues without another warning between rooms', () => {
  for (const difficulty of ['classic', 'hard']) {
    const run = createShojiRun(73, 50, difficulty);
    run.visit(50);
    run.tick(2.5, { room: 50, progress: .9 });
    for (let room = 50; room <= 54; room++) {
      assert.equal(run.encounter.phase, 'chase');
      assert.equal(run.select(room, run.plan[room].crests.indexOf(run.plan[room].clue)), 'correct');
      run.tick(.1, { room: room + 1, progress: .1 });
      assert.equal(run.failure, null);
    }
    assert.equal(run.encounter, null);
  }
});
