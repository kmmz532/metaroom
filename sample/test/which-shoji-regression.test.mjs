import test from 'node:test';
import assert from 'node:assert/strict';
import { createShojiRun, LANTERN_SECONDS } from '../plugins/which-shoji/game.js';
import { createShojiCompanion, shojiHorrorPhase } from '../plugins/which-shoji/companion-game.js';
import { updateShojiParty } from '../plugins/which-shoji/party.js';
import { futonShelter, tableShelter, shojiShelterContains } from '../rooms/which-shoji/shelter-layout.js';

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
  assert.ok(['charm', 'herb', 'talisman', 'lantern'].includes(run.search(room, slot)));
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
  const initial = update();
  assert.notEqual(initial.action.shojiCovered, true);
  assert.equal(initial.fixed.x, shelter.target.x);
  let hidden;
  for (let i = 0; i < 30; i++) {
    hidden = update();
    if (hidden.fixed) body.position = hidden.fixed;
    if (hidden.action.shojiCovered) break;
  }
  assert.equal(hidden.action.shojiCovered, true);
  assert.equal(hidden.action.concealed, true);
  body.action = hidden.action;
  assert.equal(ai.progress(body.id).hidden, true);
  run.tick(7, { room: 3, cooperative: true });
  run.tick(2.6, { room: 3, cooperative: true });
  const leaving = update();
  assert.equal(leaving.fixed.x, shelter.position.x);
  assert.notEqual(leaving.action.concealed, true);
  for (let i = 0; i < 30; i++) {
    const frame = update();
    if (!frame.fixed) break;
    body.position = frame.fixed;
  }
  assert.ok(Math.abs(body.position.x - shelter.target.x) < .01);
  assert.equal(update().fixed, undefined);
});


test('portable lanterns consume one item, expire, and synchronize independently per visitor', () => {
  const run = createShojiRun(1, 0);
  assert.equal(run.applySnapshot({ ...run.snapshot(), inventory: ['lantern','lantern'], bags: [['peer',['lantern']]] }), true);
  assert.equal(run.useItem(0, () => false), true);
  assert.equal(run.lanternFor(), LANTERN_SECONDS);
  assert.deepEqual(run.inventory, ['lantern']);
  assert.equal(run.useItem(0, () => false), false);
  assert.equal(run.lanternFor('peer'), 0);
  run.tick(2, { room: 0 });
  assert.equal(run.useItem(0, () => false, 'peer'), true);
  assert.equal(run.lanternFor(), LANTERN_SECONDS - 2);
  const guest = createShojiRun(1, 0);
  assert.equal(guest.applySnapshot(run.snapshot()), true);
  assert.equal(guest.lanternFor('peer'), LANTERN_SECONDS);
  assert.equal(guest.lanternFor(), LANTERN_SECONDS - 2);
  run.tick(LANTERN_SECONDS - 1, { room: 0 });
  assert.equal(run.lanternFor(), 0);
  assert.equal(run.lanternFor('peer'), 1);
  assert.equal(run.useItem(0, () => false), true);
  assert.equal(run.eliminate('peer','procession'), true);
  assert.equal(run.lanternFor('peer'), 0);
});

test('a stowed lantern pauses its remaining burn time and synchronizes', () => {
  const run = createShojiRun(1, 0);
  assert.equal(run.applySnapshot({ ...run.snapshot(), inventory: ['lantern'] }), true);
  assert.equal(run.useItem(0, () => false), true);
  assert.equal(run.lanternHeld(), true);
  run.tick(5, { room: 0 });
  const remaining = run.lanternFor();
  assert.equal(remaining, LANTERN_SECONDS - 5);
  assert.equal(run.toggleLantern(), true);
  assert.equal(run.lanternHeld(), false);
  run.tick(12, { room: 0 });
  assert.equal(run.lanternFor(), remaining);
  const mirror = createShojiRun(1, 0);
  assert.equal(mirror.applySnapshot(run.snapshot()), true);
  assert.equal(mirror.lanternHeld(), false);
  assert.equal(mirror.lanternFor(), remaining);
  assert.equal(mirror.toggleLantern(), true);
  assert.equal(mirror.lanternHeld(), true);
  mirror.tick(2, { room: 0 });
  assert.equal(mirror.lanternFor(), remaining - 2);
});

test('blackout does not prevent opening a shoji door', () => {
  const run = createShojiRun(1, 0);
  assert.equal(run.applySnapshot({ ...run.snapshot(), blackouts: [0] }), true);
  assert.equal(run.isBlackout(0), true);
  assert.equal(run.canOpen(0), true);
  assert.equal(run.select(0, 0), 'correct');
});

test('lanterns can be collected from optional supply rooms; old snapshots remain valid', () => {
  let fixture;
  for (let seed = 0; seed < 20 && !fixture; seed++) {
    const plan = createShojiRun(seed).plan;
    const room = plan.findIndex((p, i) => p.loot && (seed + i) % 4 === 1);
    if (room >= 0) fixture = { seed, room, slot: plan[room].keySlot };
  }
  assert.ok(fixture);
  const run = createShojiRun(fixture.seed, fixture.room);
  const { lanterns, ...old } = run.snapshot();
  assert.deepEqual(lanterns, []);
  assert.equal(run.applySnapshot(old), true);
  assert.equal(run.search(fixture.room, fixture.slot), 'lantern');
  assert.equal(run.applySnapshot({ ...run.snapshot(), lanterns: [['local', LANTERN_SECONDS + 1]] }), false);
});

test('MetAI uses the same explicit covered state under a table and inside a closet', () => {
  for (const spot of [tableShelter(2.75, .2), { kind: 'closet', x: 3.02, z: 2.74, targetX: 1.86, targetZ: 2.74,
    minX: 2.38, maxX: 3.66, minZ: 2.36, maxZ: 3.12 }]) {
    const run = createShojiRun(1, 3);
    const shelter = { ...spot, room: 3, bounds: spot, position: { x: spot.x, y: 0, z: spot.z },
      target: { x: spot.targetX, y: 0, z: spot.targetZ } };
    const body = { id: 'ai', position: shelter.target, heading: 0 };
    const world = {
      roomAt: () => 3, contains: () => true, spawn: () => shelter.target, yaw: () => 0,
      isHidden: (...args) => shojiShelterContains(shelter, ...args),
      doors: [], chests: [], shelters: [shelter], charms: [], lamps: [], colliders: () => [], lowClearance: () => false
    };
    let available = false;
    const ai = createShojiCompanion({ session: () => run, world, paused: () => false, join() {}, leave() {},
      partyId: id => id, act: () => false, reachable: () => true, shelterAvailable: () => available });
    const people = [{ id: 'local', position: shelter.target }];
    const update = () => ai.update(body, 'follow', .1, { people });
    assert.equal(update().place, true);
    run.visit(3);
    assert.equal(update().fixed, undefined);
    available = true;
    const initial = update();
    assert.equal(initial.fixed.x, shelter.target.x);
    assert.notEqual(initial.action.shojiCovered, true);
    let hidden;
    for (let i = 0; i < 30; i++) {
      hidden = update();
      if (hidden.fixed) body.position = hidden.fixed;
      if (hidden.action.shojiCovered) break;
    }
    assert.equal(hidden.action.shojiCovered, true);
    run.tick(7, { room: 3, cooperative: true });
    run.tick(2.6, { room: 3, cooperative: true });
    const leaving = update();
    assert.equal(leaving.fixed.x, shelter.position.x);
    for (let i = 0; i < 30; i++) {
      const frame = update();
      if (!frame.fixed) break;
      body.position = frame.fixed;
    }
    assert.ok(Math.abs(body.position.x - shelter.target.x) < .01);
  }
});

test('003 always offers a deterministic early supply even though it is a crest puzzle', () => {
  for (let seed = 0; seed < 100; seed++) {
    const run = createShojiRun(seed, 2);
    const room = run.plan[2], slot = room.keySlot;
    assert.equal(room.mode, 'puzzle');
    assert.ok(room.loot);
    const item = run.visibleSupply(2, slot);
    assert.ok(['charm', 'herb', 'talisman', 'lantern'].includes(item));
    assert.equal(run.visibleSupply(2, (slot + 1) % 3), null);
    assert.equal(run.visibleSupply(1, run.plan[1].keySlot), null);
    assert.equal(run.search(2, slot), item);
    assert.equal(run.visibleSupply(2, slot), null);
  }
});


test('opening a container exposes one real item without awarding it, even with a full bag', () => {
  const run = createShojiRun(42, 2);
  const slot = run.plan[2].keySlot;
  const empty = (slot + 1) % 3;
  assert.equal(run.revealedItem(2, slot), null);
  assert.equal(run.search(2, slot, 'local', true), null);
  assert.equal(run.openContainer(2, empty, 'alice'), 'empty');
  assert.equal(run.containerOpened(2, empty), true);
  assert.equal(run.searched(2, empty), true);
  assert.equal(run.revealedItem(2, empty), null);
  assert.equal(run.openContainer(2, slot, 'alice'), 'opened');
  assert.equal(run.openContainer(2, slot, 'bob'), null);
  assert.deepEqual(run.inventoryFor('alice'), []);
  const item = run.revealedItem(2, slot);
  assert.ok(['charm', 'herb', 'talisman', 'lantern'].includes(item));
  const snapshot = run.snapshot();
  const mirror = createShojiRun(42, 2);
  assert.equal(mirror.applySnapshot({...snapshot, openedContainers: [[2,[3]]]}), false);
  assert.equal(mirror.applySnapshot({...snapshot, bags: [['bob', ['charm','herb','herb','charm']]]}), true);
  assert.equal(mirror.revealedItem(2, slot), item);
  assert.equal(mirror.search(2, slot, 'bob', true), 'full');
  assert.equal(mirror.revealedItem(2, slot), item);
  assert.equal(mirror.discardItem(0, 'bob'), true);
  assert.equal(mirror.search(2, slot, 'bob', true), item);
  assert.equal(mirror.revealedItem(2, slot), null);
  assert.equal(mirror.search(2, slot, 'alice', true), null);
  assert.equal(mirror.containerOpened(2, slot), true);
});


test('talisman explains why it cannot be used without consuming it', () => {
  const run = createShojiRun(1, 0);
  assert.equal(run.applySnapshot({ ...run.snapshot(), inventory: ['talisman'] }), true);
  assert.equal(run.talismanUnavailableReason(0), 'no-encounter');
  assert.equal(run.useItem(0, () => false), false);
  assert.deepEqual(run.inventory, ['talisman']);
});


test('previously visited rooms remain interactable after progression', () => {
  let fixture;
  for (let seed = 0; seed < 100 && !fixture; seed++) {
    const probe = createShojiRun(seed);
    const room = probe.plan.findIndex(p => p.loot || p.mode === 'key');
    if (room >= 0 && room < probe.plan.length - 1) fixture = { seed, room };
  }
  assert.ok(fixture);
  const run = createShojiRun(fixture.seed, fixture.room);
  const snapshot = { ...run.snapshot(), next: fixture.room + 1, visited: [fixture.room], encounter: null };
  assert.equal(run.applySnapshot(snapshot), true);
  assert.equal(run.canInteractRoom(fixture.room), true);
  assert.equal(run.canInteractRoom(fixture.room + 1), true);
  assert.equal(run.canInteractRoom(fixture.room + 2), false);
  const slot = run.plan[fixture.room].keySlot;
  assert.equal(run.openContainer(fixture.room, slot), 'opened');
  const item = run.search(fixture.room, slot, 'local', true);
  assert.ok(['key', 'charm', 'herb', 'talisman', 'lantern'].includes(item));
});

test('chemical light activates on pickup with a full bag, extends and expires per participant', () => {
  const seed = 42, room = 4;
  const run = createShojiRun(seed, room), slot = run.plan[room].keySlot;
  const full = ['charm', 'herb', 'herb', 'lantern'];
  assert.equal(run.applySnapshot({ ...run.snapshot(), bags: [['peer', full]], glowsticks: [['peer', 60]] }), true);
  assert.equal(run.openContainer(room, slot, 'peer'), 'opened');
  assert.equal(run.revealedItem(room, slot), 'glowstick');
  assert.equal(run.search(room, slot, 'peer', true), 'glowstick');
  assert.equal(run.glowFor('peer'), 120);
  assert.equal(run.glowFor(), 0);
  assert.deepEqual(run.inventoryFor('peer'), full);
  assert.equal(run.search(room, slot, 'peer', true), null);
  run.tick(5, { room, hidden: true });
  assert.equal(run.glowFor('peer'), 115);
  const guest = createShojiRun(seed, room);
  assert.equal(guest.applySnapshot(run.snapshot()), true);
  assert.equal(guest.glowFor('peer'), 115);
  assert.equal(guest.applySnapshot({ ...run.snapshot(), glowsticks: [['peer', 121]] }), false);
  guest.tick(115, { room });
  assert.equal(guest.glowFor('peer'), 0);
  assert.equal(run.glowFor('peer'), 115);
  assert.equal(run.eliminate('peer', 'procession'), false); // the charm absorbs the first hit
  assert.equal(run.eliminate('peer', 'procession'), true);
  assert.equal(run.glowFor('peer'), 0);
  assert.equal(run.revive('peer'), true);
  assert.equal(run.glowFor('peer'), 0);
  const { glowsticks, ...old } = run.snapshot();
  assert.deepEqual(glowsticks, []);
  assert.equal(guest.applySnapshot(old), true);
});

test('the shared light command can ignite an unused lantern and then stow it', () => {
  const run = createShojiRun(1);
  assert.equal(run.toggleLantern(), false);
  assert.equal(run.applySnapshot({ ...run.snapshot(), inventory: ['lantern'] }), true);
  assert.equal(run.toggleLantern(), true);
  assert.equal(run.lanternHeld(), true);
  assert.equal(run.lanternFor(), LANTERN_SECONDS);
  assert.equal(run.toggleLantern(), true);
  assert.equal(run.lanternHeld(), false);
});
