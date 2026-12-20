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
  let reachable = () => true, act = () => false;
  const ai = createShojiCompanion({ session: () => run, world, paused: () => false, join() {}, leave() {},
    partyId: id => id, reachable: (...args) => reachable(...args), act: (...args) => act(...args) });
  return { ai, body, people, world, setReachable: fn => { reachable = fn; }, setAct: fn => { act = fn; },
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
  assert.ok(scanning.goal || scanning.face);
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
