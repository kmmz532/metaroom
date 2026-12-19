import test from 'node:test';
import assert from 'node:assert/strict';
import { createShojiRun } from '../plugins/which-shoji/game.js';
import { createShojiCompanion, shojiHorrorPhase } from '../plugins/which-shoji/companion-game.js';
import { updateShojiParty } from '../plugins/which-shoji/party.js';
import { futonShelter, shojiShelterContains } from '../rooms/which-shoji/shelter-layout.js';

test('every pursuit wing has one introductory warning and continuous chase music', () => {
  for (const difficulty of ['classic', 'hard']) for (const [first, last] of [[33, 35], [50, 54], [73, 75]]) {
    const run = createShojiRun(5, first, difficulty);
    run.visit(first);
    assert.equal(shojiHorrorPhase(run), 'chase-intro');
    run.tick(2.5, { room: first, progress: .5 });
    for (let room = first; room <= last; room++) {
      assert.equal(run.encounter.room, room);
      assert.equal(shojiHorrorPhase(run), 'chase');
      assert.equal(run.encounter.duration, difficulty === 'hard' ? 10 : 12);
      assert.equal(run.select(room, run.plan[room].crests.indexOf(run.plan[room].clue)), 'correct');
      run.tick(.1, { room: room + 1, progress: .1 });
      assert.equal(run.failure, null);
    }
    assert.notEqual(run.encounter?.kind, 'chase');
    assert.equal(run.survived, last - first + 1);
  }
});

test('a full bag leaves loot available until the visitor discards something', () => {
  const seed = 42;
  const probe = createShojiRun(seed);
  const room = probe.plan.findIndex(p => p.loot);
  const run = createShojiRun(seed, room);
  assert.equal(run.applySnapshot({ ...run.snapshot(), inventory: ['charm', 'herb', 'herb', 'charm'] }), true);
  const slot = run.plan[room].keySlot;
  assert.equal(run.search(room, slot), 'full');
  assert.equal(run.searched(room, slot), false);
  assert.equal(run.discardItem(0), true);
  assert.ok(['charm', 'herb', 'talisman'].includes(run.search(room, slot)));
  assert.equal(run.searched(room, slot), true);
  assert.equal(run.inventory.length, 4);
});

test('a paper ward repels an actual non-pursuit threat only in its room', () => {
  const run = createShojiRun(1, 3);
  assert.equal(run.applySnapshot({ ...run.snapshot(), inventory: ['talisman'], bags: [['peer', ['talisman']]] }), true);
  assert.equal(run.useItem(0, () => false), false);
  run.visit(3);
  assert.equal(run.useItem(0, () => false, 'peer', 2), false);
  assert.equal(run.useItem(0, () => false, 'peer', 3), true);
  assert.equal(run.inventoryFor('peer').length, 0);
  assert.equal(run.encounter, null);
  assert.equal(run.survived, 1);
  assert.equal(run.inventory[0], 'talisman');

  const chase = createShojiRun(1, 33);
  assert.equal(chase.applySnapshot({ ...chase.snapshot(), inventory: ['talisman'] }), true);
  chase.visit(33);
  assert.equal(chase.useItem(0, () => false), false);
  assert.equal(chase.inventory.length, 1);
  assert.equal(chase.encounter.kind, 'chase');
});

test('a paper ward is among the deterministically obtainable supplies', () => {
  const seed = 5, plan = createShojiRun(seed).plan;
  const room = plan.findIndex((p, index) => p.loot && (seed + index) % 4 === 0);
  assert.ok(room >= 0);
  const run = createShojiRun(seed, room);
  assert.equal(run.search(room, plan[room].keySlot), 'talisman');
});

test('the futon needs both the concealed state and an actual mattress position', () => {
  const spot = futonShelter(-2.86, .15);
  const shelter = { ...spot, room: 8, bounds: spot };
  const on = { x: spot.x, y: 0, z: spot.z };
  assert.equal(shojiShelterContains(shelter, 8, on), false);
  assert.equal(shojiShelterContains(shelter, 8, on, true), true);
  assert.equal(shojiShelterContains(shelter, 9, on, true), false);
  assert.equal(shojiShelterContains(shelter, 8, { x: spot.targetX, z: spot.targetZ, y: 0 }, true), false);
  const run = { encounter: { room: 8, kind: 'procession', phase: 'passing', time: 1.5, duration: 2.6, pass: 0 },
    failureFor: () => false, eliminate: id => caught.push(id) };
  const caught = [], members = [
    { id: 'hidden', position: on, action: { shojiCovered: true } },
    { id: 'exposed', position: on }
  ];
  updateShojiParty(run, members, new Map(), .1, (...args) => shojiShelterContains(shelter, ...args), { roomAt: () => 8, progress: () => .2 });
  assert.deepEqual(caught, ['exposed']);
});


test('MetAI enters and leaves a futon without standing on the mattress', () => {
  const run = createShojiRun(1, 3);
  const spot = futonShelter(-2.86, .15);
  const shelter = { ...spot, room: 3, bounds: spot, position: { x: spot.x, y: 0, z: spot.z },
    target: { x: spot.targetX, y: 0, z: spot.targetZ } };
  const body = { id: 'ai', position: shelter.target, heading: 0 };
  const world = {
    roomAt: () => 3, contains: () => true, spawn: () => shelter.target, yaw: () => 0,
    isHidden: (...args) => shojiShelterContains(shelter, ...args),
    doors: [], chests: [], shelters: [shelter], charms: [], lamps: [], colliders: () => [], lowClearance: () => false
  };
  const ai = createShojiCompanion({ session: () => run, world, paused: () => false, join() {}, leave() {},
    partyId: id => id, act: () => false, reachable: () => true });
  const people = [{ id: 'local', position: shelter.target }];
  const update = () => ai.update(body, 'follow', .1, { people });
  assert.equal(update().place, true);
  run.visit(3);
  assert.deepEqual(update().fixed, { ...shelter.position, yaw: 0 });
  body.position = shelter.position;
  const hidden = update();
  assert.equal(hidden.action.shojiCovered, true);
  assert.equal(hidden.action.concealed, true);
  body.action = hidden.action;
  assert.equal(ai.progress(body.id).hidden, true);
  run.tick(7, { room: 3, cooperative: true });
  run.tick(2.6, { room: 3, cooperative: true });
  const leaving = update();
  assert.deepEqual(leaving.fixed, { ...shelter.target, yaw: 0 });
  assert.notEqual(leaving.action.concealed, true);
  body.position = shelter.target;
  assert.equal(update().fixed, undefined);
});
