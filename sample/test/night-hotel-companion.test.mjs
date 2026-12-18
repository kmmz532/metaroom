// AIの仲間がプレイヤー役と一緒に進めるかを確かめる
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ID, simulate, simulateInWorker } from './night-hotel-companion-simulation.mjs';
import { chooseCloset, freeClosets, searchTask } from '../plugins/night-hotel/companion-game.js';
import { closetCode, createRun, othersClosetMoves } from '../plugins/night-hotel/game.js';
import { planRoom, ROOM_COUNT } from '../rooms/night-hotel/room-plan.js';

// 長い模擬は同時に進める
describe('whole runs', { concurrency: true }, () => {
  test('the companion joins, finds keys, hides, runs and opens doors from room 1 to the end', async () => {
    await Promise.all([1, 7, 42].map(async (seed) => {
      const { s, log, time } = await simulateInWorker(seed, 1, ROOM_COUNT, { maxSeconds: 4000 });
      const detail = `seed ${seed}: room ${s.room}, ${s.phase}, ${Math.round(time)} s, ${JSON.stringify(s.failure)}, caught ${log.caught}, ${JSON.stringify([...log.said])}`;
      assert.equal(s.phase, 'complete', detail);
      assert.ok(log.keys > 10, detail);
      assert.equal(log.caught.filter((hit) => hit.startsWith(ID)).length, 0, detail);
    }));
  });

  test('the companion carries on alone until the eliminated player revives at a checkpoint', async () => {
    await Promise.all([[7, 5, 11], [42, 31, 35]].map(async ([seed, loseAt, revived]) => {
      const { s, log } = await simulateInWorker(seed, 1, revived, { loseAt, maxSeconds: 2500, probeSoloDecisions: seed === 7 });
      assert.equal(log.revived, revived, `seed ${seed}: room ${s.room}, ${s.phase}, ${JSON.stringify(s.failure)}, caught ${log.caught}`);
      if (seed === 7) {
        assert.ok(log.soloDecisions?.some(decision => decision.accepted), 'solo gameplay should accept a model decision');
        assert.ok(log.soloDecisions.every(decision => !decision.actions.includes('follow')), 'no spectator-follow choice');
      }
    }));
  });
});

test('follow mode searches and opens doors only on request', () => {
  for (const [seed, room] of [[42, 2], [42, 6]]) {
    const following = simulate(seed, room, room, { auto: false, maxSeconds: 20 });
    assert.equal(following.log.keys, 0);
    const alone = simulate(seed, room, room, { auto: false, maxSeconds: 150, orders: { 2: 'search' } });
    assert.equal(alone.s.room, room);
    assert.equal(alone.s.phase, 'safe');
    assert.ok(alone.s.key || !planRoom(seed, room).keyPlace, `room ${room}: the key was not found`);
  }
  const asked = simulate(42, 2, 2, { auto: false, maxSeconds: 150, orders: { 100: 'open' } });
  assert.ok(asked.s.room > 2, `room ${asked.s.room}, said ${[...asked.log.said.keys()]}`);
});

test('the companion never opens reception even when asked', () => {
  const result=simulate(42,1,1,{playerStarts:false,auto:true,maxSeconds:30,orders:{5:'open'}});
  assert.equal(result.s.room,1);
  assert.equal(result.s.phase,'safe');
});

test('closet doors move for other members entering and leaving, but not for the local player or a capture', () => {
  const code = closetCode(4, 1);
  const moves = (was, now, id = ID) => othersClosetMoves([['local', false], [id, was]], [['local', false], [id, now]], 'local');
  assert.deepEqual(moves(false, code), [code]);
  assert.deepEqual(moves(code, false), [code]);
  assert.deepEqual(moves(code, code), []);
  assert.deepEqual(moves(code, 1), []);
  assert.deepEqual(othersClosetMoves([['local', false]], [['local', code]], 'local'), []);
});

test('the closet nearest to the player is left free', () => {
  const closets = [0, 1].map((index) => ({ index, target: { x: index * 4, z: 0 } }));
  const s = { room: 5, start: 1, party: [['local', false, 'F'], [ID, false, 'F']] };
  const rooms = [{ number: 5, closets }];
  const pick = () => chooseCloset(s, freeClosets(s, rooms), { x: 0, z: 0 }, { x: 0.5, z: 0 }, 'local');
  assert.equal(pick().closet.index, 1);
  s.party[0][1] = closetCode(5, 0);
  assert.equal(pick().closet.index, 1);
  s.party[0][1] = closetCode(5, 1);
  assert.equal(pick().closet.index, 0);
});

test('a key in a closed drawer is not taken before the drawer is opened', () => {
  const run = createRun(3, 'local');
  const drawers = [0, 1, 2].map((index) => ({ index, target: { x: index, z: 0 } }));
  const room = { number: 1, plan: { keyPlace: 'drawer', keyDrawer: 1 }, drawers, keyTarget: { x: 1, z: 0 } };
  const kinds = [];
  for (let i = 0; i < 4; i++) {
    const task = searchTask(run.state, room);
    kinds.push(task.kind);
    if (task.kind === 'drawer') run.act('local', 'drawer', task.index);
  }
  assert.deepEqual(kinds, ['drawer', 'drawer', 'key', 'key']);
});
