import test from 'node:test';
import assert from 'node:assert/strict';
import { createShojiRun } from '../plugins/which-shoji/game.js';
import { createShojiCompanion, shojiDoorChoice, shojiHorrorPhase, shojiFearPhase } from '../plugins/which-shoji/companion-game.js';
import { fearAction, fearLevel } from '../plugins/night-hotel/api/fear-state.js';
import { createFearFace } from '../plugins/surprised/scared-face.js';
import { updateShojiParty } from '../plugins/which-shoji/party.js';
import { createShojiPlan, partyRoomWindow, SHOJI_ORIGIN } from '../rooms/which-shoji/layout.js';

import { createShojiSpatialMap, shojiChestLayout } from '../rooms/which-shoji/spatial.js';
function spatialWorld(run) {
  const map = createShojiSpatialMap(run.plan);
  return { ...map, roomAt: map.locate, contains: p => map.locate(p) >= 0 };
}

test('AI reads visible clues and numbered exit for every room without using key slots', () => {
  for (const seed of [0, 1, 19, 987]) {
    for (const plan of createShojiPlan(seed)) {
      for (let step = 0; step < plan.order.length; step++) assert.equal(plan.crests[shojiDoorChoice(plan, step)], plan.order[step]);
    }
  }
});

test('AI enters by placement, waits in reception and searches each reachable chest', () => {
  const run = createShojiRun(123, 0);
  const body = { id: 'ai', position: { x: 0, z: 0 }, heading: Math.PI };
  const spatial = spatialWorld(run);
  const people = [{ id: 'local', position: spatial.spawn(0), yaw: Math.PI }];
  let joined, action;
  const world = { ...spatial, colliders: () => [], lowClearance: () => false, isHidden: () => false, chests: [], charms: [], lamps: [], doors: [] };
  const adapter = createShojiCompanion({ session: () => run, world, paused: () => false, join: id => { joined = id; }, leave() {},
    partyId: id => id, reachable: () => true, act: (id, kind, room, index) => {
      action = { kind, room, index };
      if (kind === 'openContainer') {
        const result = run.openContainer(room, index, id);
        world.chests[index].contentsReady = result === 'opened';
        return result;
      }
      return run.search(room, index, id, true);
    } });
  assert.equal(adapter.update(body, 'follow', .1, { auto: true, people }).place, true);
  assert.equal(joined, body.id);
  body.position = spatial.spawn(0);
  adapter.update(body, 'follow', .1, { auto: true, people });
  assert.equal(action, undefined);
  run.select(0, shojiDoorChoice(run.plan[0], 0));
  body.position = spatial.spawn(1);
  people[0].position = spatial.spawn(1);
  world.chests = [0, 1, 2].map(slot => ({ room: 1, slot, target: { x: body.position.x + slot * .2, z: body.position.z } }));
  adapter.update(body, 'follow', .1, { auto: true, people });
  assert.deepEqual(action, { kind: 'openContainer', room: 1, index: 0 });
  assert.equal(run.hasKey(1), false);
  for (let i = 0; i < 6 && !run.hasKey(1); i++) adapter.update(body, 'search', 1.2, { auto: false, people });
  assert.equal(run.hasKey(1), true);
  assert.deepEqual(action, { kind: 'search', room: 1, index: run.plan[1].keySlot });
  assert.equal(world.contains(body.position), true);
  assert.equal(world.contains({ x: SHOJI_ORIGIN.x, z: 100 }), false);
  run.eliminate(body.id, 'chase', 1);
  assert.equal(adapter.update(body, 'follow', .1, { people }).visible, false);
  run.revive(body.id);
  assert.equal(adapter.update(body, 'follow', .1, { people }).place, true);
});

test('an AI amulet protects the whole exposure, not just one frame', () => {
  const run = createShojiRun(123, 10);
  assert.equal(run.collectCharm(10, 'ai'), true);
  for (let room = 10; room < 13; room++) {
    const plan = run.plan[room];
    run.visit(room);
    if (run.encounter) run.tick(100, { room, cooperative: true });
    if (run.encounter) run.tick(100, { room, cooperative: true });
    if (plan.mode === 'key') run.search(room, plan.keySlot);
    for (let i = 0; i < plan.order.length; i++) run.select(room, shojiDoorChoice(plan, i));
  }
  // Exercise the same exposure across multiple frames using a deterministic fixture.
  const spatial = spatialWorld(run);
  const position = spatial.spawn(13);
  const encounter = { room: 13, kind: 'procession', phase: 'passing', time: 1, duration: 2.6, pass: 0 };
  const fixture = { encounter, failureFor: id => run.failureFor(id), eliminate: (...args) => run.eliminate(...args) };
  const motion = new Map();
  for (let frame = 0; frame < 10; frame++) updateShojiParty(fixture, [{ id: 'ai', position }], motion, .1, () => false, spatial);
  assert.equal(run.wards, 1);
  assert.equal(run.failureFor('ai'), null);
  encounter.pass = 1;
  updateShojiParty(fixture, [{ id: 'ai', position }], motion, .1, () => false, spatial);
  assert.equal(run.failureFor('ai').reason, 'procession');
});

test('room windows retain separated party members without generating intervening rooms', () => {
  assert.deepEqual(partyRoomWindow([2, 17, 2]), [0, 1, 2, 3, 15, 16, 17, 18]);
  assert.deepEqual(partyRoomWindow([20, 21], 20), [20, 21, 22]);
});


test('MetAI shares Shoji fear, gaze and recovery for nearby threats and wrong doors', () => {
  const run = createShojiRun(123, 3);
  const spatial = spatialWorld(run);
  const body = { id: 'ai', position: spatial.spawn(3), heading: Math.PI };
  const people = [{ id: 'local', position: spatial.spawn(3), yaw: Math.PI }];
  const world = { ...spatial, colliders: () => [], lowClearance: () => false, isHidden: () => false,
    chests: [], charms: [], lamps: [], doors: [], shelters: [] };
  const adapter = createShojiCompanion({ session: () => run, world, paused: () => false, join() {}, leave() {},
    partyId: id => id, reachable: () => false, act: () => false });
  const next = () => adapter.update(body, 'follow', .1, { people });
  next();
  assert.equal(next().action.hotelFear, 0);
  run.visit(3);
  const warning = next();
  assert.equal(warning.action.hotelFear, .75);
  assert.ok(warning.action.hotelGaze > .9);
  const disabled = { ...warning.action };
  warning.present(disabled, { expressive: false });
  assert.equal(disabled.hotelFear, 0);
  assert.equal(disabled.hotelGaze, 0);
  run.tick(100, { room: 3, cooperative: true });
  assert.equal(next().action.hotelFear, 1);
  body.position = spatial.spawn(0);
  assert.equal(next().action.hotelFear, 0);
  body.position = spatial.spawn(3);
  run.tick(100, { room: 3, cooperative: true });
  assert.equal(next().action.hotelFear, 0);
  world.doors.push({ room: 3, timeout: 1 });
  assert.equal(next().action.hotelFear, .75);
  world.doors[0].timeout = 0;
  assert.equal(next().action.hotelFear, 0);
});

test('shared presentation maps pursuit, repeated procession, fear face and synchronized gaze', () => {
  const run = { encounter: { room: 50, kind: 'chase', phase: 'warning' } };
  assert.equal(shojiHorrorPhase(run), 'chase-intro');
  assert.equal(fearLevel(shojiFearPhase(run, 51)), 1);
  assert.equal(fearLevel(shojiFearPhase(run, 53)), 0);
  run.encounter = { room: 50, kind: 'echo', phase: 'gap' };
  assert.equal(shojiHorrorPhase(run), 'rebound');
  assert.equal(fearLevel(shojiFearPhase(run, 50)), .75);
  assert.equal(shojiFearPhase(run, 53, true), 'failed');
  assert.deepEqual(fearAction(1, 12.3456), { hotelFear: 1, hotelGaze: 1, hotelGazeTime: 12.346 });
  assert.deepEqual(fearAction(0, 12), { hotelFear: 0, hotelGaze: 0, hotelGazeTime: 0 });
  const face = createFearFace();
  assert.equal(face.update(new Set(['surprised']), 1, .1).expression, 'surprised');
  assert.ok(face.update(new Set(['eyeWide', 'mouthOpen']), 1, .1).face.eyeWide > 0);
  assert.deepEqual(face.update(new Set(['eyeWide']), 0, .1), {});
});


test('AI explores optional side-room chests before advancing when asked to search', () => {
  const seed = 42, plan = createShojiPlan(seed), map = createShojiSpatialMap(plan);
  const room = map.annexes.findIndex((annex, i) => annex && plan[i].loot);
  assert.ok(room >= 4);
  const run = createShojiRun(seed, room), spatial = spatialWorld(run);
  const body = { id: 'ai', position: spatial.spawn(room), heading: Math.PI };
  const people = [{ id: 'local', position: body.position, yaw: Math.PI }];
  const chests = shojiChestLayout(plan[room], map.annexes[room]).map((p, slot) =>
    ({ slot, room, target: map.point(room, p.targetX, p.targetZ) }));
  const world = { ...spatial, colliders: () => [], lowClearance: () => false, isHidden: () => false,
    chests, charms: [], lamps: [], doors: [], shelters: [] };
  const actions = [];
  const adapter = createShojiCompanion({ session: () => run, world, paused: () => false,
    join() {}, leave() {}, partyId: id => id, reachable: (a, b, reach) => Math.hypot(a.x - b.x, a.z - b.z) < reach,
    act: (id, kind, index, slot) => {
      actions.push({ kind, slot });
      if (kind === 'openContainer') {
        const result = run.openContainer(index, slot, id);
        chests[slot].contentsReady = result === 'opened';
        return result;
      }
      return run.search(index, slot, id, true);
    } });
  const update = () => adapter.update(body, 'search', .1, { people });
  assert.equal(update().place, true);
  for (let i = 0; i < 100; i++) {
    const motion = update();
    if (motion.order === 'follow') break;
    assert.ok(chests.some(c => c.target === motion.goal) || actions.length > 0);
    if (motion.goal) body.position = motion.goal;
  }
  assert.equal(run.glowFor(body.id), 65);
  assert.deepEqual(run.inventoryFor(body.id), []);
  assert.equal(run.next, room);
  assert.equal(new Set(actions.map(({ kind, slot }) => kind + ':' + slot)).size, actions.length);
  assert.ok(actions.some(a => a.kind === 'openContainer' && a.slot === plan[room].keySlot));
  assert.ok(actions.some(a => a.kind === 'search' && a.slot === plan[room].keySlot));
});

test('hard pursuit chooses a visible numbered sign rather than the hidden correct flag', () => {
  const room = 33, run = createShojiRun(123, room, 'hard');
  const spatial = spatialWorld(run);
  const position = spatial.spawn(room);
  const body = { id: 'ai', position, heading: 0 };
  const doors = [
    { room, index: 0, correct: true, target: { x: position.x, z: position.z + .3 } },
    { room, index: 1, correct: false, target: { x: position.x + .2, z: position.z + .3 } }
  ];
  const world = { ...spatial, colliders: () => [], lowClearance: () => false, isHidden: () => false,
    chests: [], charms: [], lamps: [], shelters: [], doors, exitSign: door => door.index === 1 };
  const actions = [];
  const adapter = createShojiCompanion({ session: () => run, world, paused: () => false,
    join() {}, leave() {}, partyId: id => id, reachable: () => true,
    act: (id, kind, index, slot) => { actions.push({ kind, index, slot }); return true; } });
  adapter.update(body, 'open', .1);
  run.visit(room);
  run.tick(3, { room, cooperative: true });
  assert.equal(run.encounter?.phase, 'chase');
  adapter.update(body, 'open', .1);
  assert.deepEqual(actions, [{ kind: 'door', index: room, slot: 1 }]);
});
