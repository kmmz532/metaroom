import test from 'node:test';
import assert from 'node:assert/strict';
import { createShojiRun } from '../plugins/which-shoji/game.js';
import { createShojiCompanion } from '../plugins/which-shoji/companion-game.js';
import { createShojiSpatialMap } from '../rooms/which-shoji/spatial.js';

function fixture(run, room = run.next) {
  const spatial = createShojiSpatialMap(run.plan);
  const position = spatial.spawn(room);
  const body = { id: 'ai', position, heading: 0 };
  const people = [{ id: 'local', position, yaw: 0 }];
  const world = { ...spatial, roomAt: spatial.locate, contains: p => spatial.locate(p) >= 0,
    colliders: () => [], lowClearance: () => false, isHidden: () => false,
    chests: [], charms: [], lamps: [], doors: [], shelters: [] };
  let reachable = () => true, visible = (...args) => reachable(...args), act = () => false;
  const ai = createShojiCompanion({ session: () => run, world, paused: () => false, join() {}, leave() {},
    partyId: id => id, reachable: (...args) => reachable(...args), visible: (...args) => visible(...args), act: (...args) => act(...args) });
  return { ai, body, people, world, setReachable: fn => { reachable = fn; }, setAct: fn => { act = fn; }, setVisible: fn => { visible = fn; },
    update: (order = 'wait', dt = .1) => ai.update(body, order, dt, { people }) };
}

test('hard AI does not expose an unseen passing threat in fear, conversation or action availability', () => {
  const run = createShojiRun(1, 3, 'hard');
  run.visit(3);
  run.tick(5, { room: 3, cooperative: true });
  assert.equal(run.encounter.phase, 'passing');
  const f = fixture(run);
  f.world.threatPosition = () => ({ x: f.body.position.x, z: f.body.position.z + 2 });
  f.setReachable(() => false);
  f.update();
  assert.equal(f.update().action.hotelFear, 0);
  assert.equal(f.ai.calm(), true);
  assert.equal(f.ai.progress('ai').danger, false);
  assert.ok(!f.ai.situation().some(([key]) => key.includes('encounter')));
  f.setReachable(() => true);
  assert.equal(f.update().action.hotelFear, 1);
  assert.equal(f.ai.calm(), false);
  assert.equal(f.ai.progress('ai').phase, 'passing');
  assert.ok(f.ai.situation().some(([key]) => key.endsWith('procession.passing')));
  f.setReachable(() => false);
  run.tick(2.6, { room: 3, cooperative: true });
  assert.equal(run.encounter, null);
  f.update();
  assert.equal(f.ai.progress('ai').phase, 'passing');
  f.update('wait', 6);
  assert.equal(f.ai.calm(), true);
  assert.ok(!f.ai.situation().some(([key]) => key.includes('encounter')));
  assert.equal(f.update().action.hotelFear, 0);
});

test('hard AI conversation uses its own physical room rather than the party frontier', () => {
  const run = createShojiRun(123, 3, 'hard');
  const f = fixture(run, 1);
  f.update();
  assert.deepEqual(f.ai.situation()[0], ['hotel.ai.room', { number: 2, count: 100 }]);
  assert.ok(f.ai.situation().some(([key]) => key === 'sample.shoji.objective.key'));
});

test('hard explicit search explores until a previously unseen chest is actually observed', () => {
  const probe = createShojiRun(42);
  const room = probe.plan.findIndex(plan => plan.loot && plan.mode !== 'key');
  assert.ok(room >= 0);
  const run = createShojiRun(42, room, 'hard');
  const f = fixture(run);
  const chest = { room, slot: run.plan[room].keySlot, target: { x: f.body.position.x, z: f.body.position.z - .8 } };
  f.world.chests.push(chest);
  const actions = [];
  f.setAct((id, kind, room, slot) => {
    actions.push(kind);
    if (kind === 'openContainer') return run.openContainer(room, slot, id);
    return run.search(room, slot, id, true);
  });
  f.update('search');
  const scanning = f.update('search');
  assert.equal(scanning.order, 'search');
  assert.ok(scanning.goal || scanning.turn);
  assert.equal(f.ai.progress('ai').busy, true);
  assert.deepEqual(actions, []);
  f.body.heading = Math.PI;
  f.update('search');
  assert.deepEqual(actions, ['openContainer']);
  assert.equal(run.inventoryFor('ai').length, 0);
  f.update('search', 1.2);
  assert.deepEqual(actions, ['openContainer']);
  chest.contentsReady = true;
  f.update('search');
  assert.deepEqual(actions, ['openContainer', 'search']);
  assert.equal(run.inventoryFor('ai').length, 1);
});

test('hard optional search finishes a finite sweep if no container can be seen', () => {
  const normal = createShojiRun(1, 4, 'hard');
  const g = fixture(normal);
  const p = g.body.position;
  g.world.nearBounds = () => ({ minX: p.x + .1, maxX: p.x + .2, minZ: p.z + .1, maxZ: p.z + .2 });
  assert.notEqual(normal.plan[4].mode, 'key');
  g.update('search');
  let motion;
  for (let i = 0; i < 20; i++) {
    motion = g.update('search', 1);
    if (motion.goal) g.body.position = motion.goal;
    if (motion.order === 'follow') break;
  }
  assert.equal(motion.order, 'follow');
  assert.equal(g.ai.progress('ai').busy, false);
});

test('hard AI wrong-door fright applies exhaustion and can recover with its own herb', () => {
  const probe = createShojiRun(123);
  const room = probe.plan.findIndex((plan, i) => i >= 12 && plan.mode === 'passage' && !plan.threat);
  assert.ok(room >= 12);
  const run = createShojiRun(123, room, 'hard', () => .5);
  const f = fixture(run);
  const wrong = run.plan[room].crests.findIndex(crest => crest !== run.plan[room].clue);
  f.world.doors.push({ room, index: wrong, target: { x: f.body.position.x, z: f.body.position.z + .3 } });
  f.world.exitSign = () => true;
  assert.equal(run.applySnapshot({ ...run.snapshot(), bags: [['ai', ['herb']]] }), true);
  const actions = [];
  f.setAct((id, kind, index, slot) => {
    actions.push(kind);
    return kind === 'door' ? run.select(index, slot, id, true) : run.useItem(slot, () => true, id, index);
  });
  f.update('open');
  const wrongMove = f.update('open');
  assert.equal(run.penalty, 'fright');
  assert.equal(wrongMove.action.id, 'hotel-exhaustion');
  assert.equal(wrongMove.moveSpeed, 0);
  assert.deepEqual(actions, ['door']);
  const recovery = f.update('open');
  assert.deepEqual(actions, ['door', 'use']);
  assert.deepEqual(run.inventoryFor('ai'), []);
  assert.equal(recovery.action.id, 'hotel-exhaustion');
  f.update('open');
  assert.deepEqual(actions, ['door', 'use']);
});


test('hard AI retries another observed container when its first approach is blocked', () => {
  const run = createShojiRun(123, 1, 'hard');
  const f = fixture(run);
  const p = f.body.position;
  const first = { room: 1, slot: 0, target: { x: p.x, z: p.z + 1 } };
  const second = { room: 1, slot: 1, target: { x: p.x, z: p.z + 2 } };
  f.world.chests.push(first, second);
  f.setVisible(() => true);
  f.setReachable(() => false);
  f.update('search');
  assert.deepEqual(f.update('search').goal, first.target);
  f.body.blocked = true;
  let motion;
  for (let i = 0; i < 8; i++) {
    motion = f.update('search', .5);
    if (motion.goal === second.target) break;
  }
  assert.equal(motion.goal, second.target);
});

test('hard AI does not repeatedly send a rejected interaction every frame', () => {
  const run = createShojiRun(123, 1, 'hard');
  const f = fixture(run), p = f.body.position;
  f.world.chests.push({ room: 1, slot: 0, target: { x: p.x, z: p.z + .3 } });
  let attempts = 0;
  f.setAct(() => { attempts++; return false; });
  f.update('search');
  for (let i = 0; i < 20; i++) f.update('search', .1);
  assert.equal(attempts, 1);
});

// Use the real walls/furniture and shared A* pathfinder, rather than making
// every goal reachable or teleporting directly onto a clue.
test('hard AI can solve a real wall-mounted clue and walk through the opened shoji', async () => {
  const { createWhichShoji } = await import('../rooms/which-shoji/index.js');
  const { Group } = await import('three');
  const { clearApproach, shortApproach } = await import('../plugins/night-hotel/api/interaction-assist.js');
  const { findPath } = await import('../plugins/ai-companion/path.js');
  const previous = globalThis.document;
  globalThis.document = { createElement() {
    const canvas = { width: 0, height: 0 };
    const context = new Proxy({}, { get: (target, key) => key === 'createRadialGradient' ? () => ({ addColorStop() {} }) :
      ['getImageData', 'createImageData'].includes(key) ? () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4) }) : target[key] ?? (() => {}) });
    canvas.getContext = () => context;
    return canvas;
  } };
  const world = createWhichShoji(new Group());
  try {
    const run = createShojiRun(73, 2, 'hard');
    world.reset(run.plan, 2);
    for (const _step of world.build()) { /* prepare materials and initial rooms */ }
    const body = { id: 'ai', position: world.spawn(2), heading: world.yaw(2) };
    const approach = (from, to, reach) => shortApproach(from, to, reach) && clearApproach(from, to, world.colliders());
    const visible = (from, to, range) => shortApproach(from, to, range) && clearApproach(from, to, world.colliders(), 0);
    let order = 'open';
    const ai = createShojiCompanion({ session: () => run, world, paused: () => false, join() {}, leave() {}, partyId: id => id,
      reachable: approach, visible, act(id, kind, room, index) {
        if (kind !== 'door') return false;
        const result = run.select(room, index, id, true);
        if (result === 'correct') world.markProgress(run.next, run.firstDoor);
        return Boolean(result);
      } });
    const people = [{ id: 'local', position: world.spawn(2), yaw: body.heading }];
    const dt = .2;
    for (let frame = 0; frame < 450; frame++) {
      const room = world.roomAt(body.position);
      world.update(dt, { position: { ...body.position, y: 1.5 } }, room, false, run, [room]);
      const motion = ai.update(body, order, dt, { people });
      if (motion.order === 'follow' && run.next === 3) order = 'open';
      if (motion.turn) body.heading += motion.turn;
      if (motion.face) body.heading = Math.atan2(motion.face.x - body.position.x, motion.face.z - body.position.z);
      body.blocked = false;
      if (motion.goal) {
        const { goal, reach = .35, accept } = motion;
        const geometry = ai.world();
        const path = findPath(body.position, goal, { bounds: geometry.bounds, boxes: geometry.boxes(), done: p =>
          Math.hypot(p.x - goal.x, p.z - goal.z) <= reach && (!accept || accept(p)) });
        body.blocked = !path;
        if (path?.length > 1) {
          const next = path[1], dx = next.x - body.position.x, dz = next.z - body.position.z;
          const length = Math.hypot(dx, dz), step = Math.min(length, (motion.moveSpeed ?? 1.6) * dt);
          body.heading = Math.atan2(dx, dz);
          body.position = { x: body.position.x + dx / length * step, z: body.position.z + dz / length * step };
        }
      }
      if (world.roomAt(body.position) === 3) break;
    }
    assert.equal(run.mistakes, 0);
    assert.equal(run.next, 3);
    assert.equal(world.roomAt(body.position), 3);
  } finally {
    world.dispose();
    globalThis.document = previous;
  }
});


test('hard AI crouches through a chase at the same speed as the player', () => {
  const run = createShojiRun(73, 50, 'hard');
  const f = fixture(run);
  const p = f.body.position;
  f.world.lowClearance = () => true;
  f.world.doors.push({ room: 50, index: 0, target: { x: p.x, z: p.z + 3 } });
  f.world.exitSign = () => true;
  run.visit(50);
  f.update('open');
  const motion = f.update('open');
  assert.ok(motion.goal);
  assert.equal(motion.crouch, true);
  assert.equal(motion.moveSpeed, 2.35);
  assert.equal(motion.rescue, false);
});


test('placement uses the destination room bounds rather than the previous body location', () => {
  const run = createShojiRun(123, 20, 'hard');
  const f = fixture(run, 0);
  f.people[0].position = f.world.spawn(20);
  assert.equal(f.update().place, true);
  assert.deepEqual(f.ai.world().bounds, f.world.nearBounds(20));
});

test('hard AI does not continuously spin when the only survey point has no visible exit', () => {
  const run = createShojiRun(123, 1, 'hard');
  const f = fixture(run), p = f.body.position;
  f.world.nearBounds = () => ({ minX: p.x + .1, maxX: p.x + .2, minZ: p.z + .1, maxZ: p.z + .2 });
  f.update('open');
  let rotated = 0;
  for (let i = 0; i < 100; i++) {
    const motion = f.update('open', .1);
    assert.ok(!motion.goal);
    f.body.heading += motion.turn ?? 0;
    rotated += Math.abs(motion.turn ?? 0);
  }
  assert.ok(Math.abs(rotated - 4 * Math.PI / 3) < 1e-6);
  // A changed room may warrant a new survey, but only after a pause.
  let next = 0;
  for (let i = 0; i < 80; i++) {
    const motion = f.update('open', .1);
    f.body.heading += motion.turn ?? 0;
    next += motion.turn ?? 0;
  }
  assert.ok(next < -1);
});

test('hard AI keeps its current container approach when another chest becomes closer', () => {
  const run = createShojiRun(123, 1, 'hard');
  const f = fixture(run), p = f.body.position;
  const first = { room: 1, slot: 0, target: { x: p.x, z: p.z + 1 } };
  const second = { room: 1, slot: 1, target: { x: p.x + 2, z: p.z + 1 } };
  f.world.chests.push(first, second);
  f.setVisible(() => true);
  f.setReachable(() => false);
  f.update('search');
  assert.equal(f.update('search').goal, first.target);
  f.body.position = { x: p.x + 1.6, z: p.z + .2 };
  assert.equal(f.update('search').goal, first.target);
});

test('hard AI begins an urgent shelter survey at its current position when 004 warns', () => {
  const run = createShojiRun(73, 3, 'hard');
  const f = fixture(run);
  f.update('open');
  run.visit(3);
  const motion = f.update('open', .1);
  assert.equal(motion.goal, undefined);
  assert.equal(motion.turn, .4);
  // No hidden target may be used until it is actually recognized.
  assert.equal(motion.fixed, undefined);
});

test('hard AI recognizes a visible screen face even when its entrance is occluded', () => {
  const run = createShojiRun(73, 3, 'hard');
  const f = fixture(run), p = f.body.position;
  const target = { x: p.x + 1.5, z: p.z + 1 };
  const face = { x: p.x, z: p.z + 1 };
  f.world.shelters.push({ room: 3, kind: 'screen', target, sight: [face], position: target });
  f.setVisible((_from, to) => to === face);
  f.setReachable((from, to, reach) => Math.hypot(from.x - to.x, from.z - to.z) <= reach);
  f.update('open');
  run.visit(3);
  const motion = f.update('open');
  assert.equal(motion.goal, target);
  assert.equal(motion.run, true);
});

test('hard AI left in shelterless 003 crosses an observed open shoji when 004 warns', () => {
  const run = createShojiRun(73, 3, 'hard');
  const f = fixture(run, 2), p = f.body.position;
  f.people[0].position = f.world.spawn(3);
  f.world.doors.push({ room: 2, index: 0, open: true, amount: 1, target: { x: p.x, z: p.z + 1 },
    collision: { minX: p.x - .5, maxX: p.x + .5, minZ: p.z + 1.9, maxZ: p.z + 2.1 } });
  f.update('open');
  run.visit(3);
  const motion = f.update('open');
  assert.ok(motion.goal);
  assert.ok(motion.goal.z > p.z + 2);
  assert.equal(motion.run, true);
});

test('hard AI entering 004 can find and enter actual cover before the first procession', async () => {
  const { createWhichShoji } = await import('../rooms/which-shoji/index.js');
  const { Group } = await import('three');
  const { clearApproach, shortApproach } = await import('../plugins/night-hotel/api/interaction-assist.js');
  const { findPath } = await import('../plugins/ai-companion/path.js');
  const previous = globalThis.document;
  globalThis.document = { createElement() {
    const canvas = { width: 0, height: 0 };
    const context = new Proxy({}, { get: (target, key) => key === 'createRadialGradient' ? () => ({ addColorStop() {} }) :
      ['getImageData', 'createImageData'].includes(key) ? () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4) }) : target[key] ?? (() => {}) });
    canvas.getContext = () => context;
    return canvas;
  } };
  const world = createWhichShoji(new Group());
  try {
    for (const seed of [1, 73, 123]) {
      const run = createShojiRun(seed, 3, 'hard');
      world.reset(run.plan, 3);
      for (const _step of world.build()) { /* prepare geometry */ }
      const body = { id: 'ai', position: world.spawn(3), heading: world.yaw(3) };
      const approach = (from, to, reach) => shortApproach(from, to, reach) && clearApproach(from, to, world.colliders());
      const visible = (from, to, range) => shortApproach(from, to, range) && clearApproach(from, to, world.colliders(), 0);
      const ai = createShojiCompanion({ session: () => run, world, paused: () => false, join() {}, leave() {}, partyId: id => id,
        reachable: approach, visible, act: () => false });
      ai.update(body, 'open', .1, { people: [] });
      run.visit(3);
      const dt = .1;
      let hidden = false;
      for (let frame = 0; frame < 50; frame++) {
        world.update(dt, { position: { ...body.position, y: 1.5 } }, 3, false, run, [3]);
        const motion = ai.update(body, 'open', dt, { people: [] });
        body.heading += motion.turn ?? 0;
        body.blocked = false;
        if (motion.goal) {
          const { goal, reach = .35, accept } = motion, geo = ai.world();
          const path = findPath(body.position, goal, { bounds: geo.bounds, boxes: geo.boxes(), done: p =>
            Math.hypot(p.x - goal.x, p.z - goal.z) <= reach && (!accept || accept(p)) });
          body.blocked = !path;
          if (path?.length > 1) {
            const next = path[1], dx = next.x - body.position.x, dz = next.z - body.position.z;
            const length = Math.hypot(dx, dz), step = Math.min(length, (motion.moveSpeed ?? 1.6) * dt);
            body.heading = Math.atan2(dx, dz);
            body.position = { x: body.position.x + dx / length * step, z: body.position.z + dz / length * step };
          }
        } else if (motion.fixed) {
          const { x, z, yaw } = motion.fixed, dx = x - body.position.x, dz = z - body.position.z;
          const d = Math.hypot(dx, dz), fraction = d ? Math.min(1, 1.6 * dt / d) : 0;
          body.position = { x: body.position.x + dx * fraction, z: body.position.z + dz * fraction };
          body.heading = yaw;
        }
        hidden = world.isHidden(3, body.position, motion.action.shojiCovered === true);
        if (hidden) break;
        run.tick(dt, { room: 3, cooperative: true });
      }
      assert.ok(hidden, 'seed ' + seed);
    }
  } finally {
    world.dispose();
    globalThis.document = previous;
  }
});
