import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom, createScreen } from '../../test/support/entity-room.mjs';
import { AI_ID, MeteorMatch, ROUNDS } from '../rooms/ai-test-room/meteor-match.js';

const ID = 'meteor';
const open = options => {
  const room = createRoom(place => place(ID, new MeteorMatch(), { prompts: false }), options);
  const match = who => room.screens[who].service.get(ID);
  const act = (who, name, value) => { room.screens[who].service.perform(ID, name, value); };
  const agree = () => {
    const states = Object.values(room.screens).map(screen => screen.state(ID));
    for (const state of states) assert.deepEqual(state, states[0]);
    return states[0];
  };
  return { ...room, match, act, agree };
};
// 目標の中心を通る時刻。画面で見て押す人の代わり
const centre = match => {
  let best = 0, error = Infinity;
  for (let at = match.world.time; at < match.world.time + 9; at += 0.01) {
    const gap = match.cometAt(at) - match.targetAt(at);
    const off = Math.abs(Math.atan2(Math.sin(gap), Math.cos(gap)));
    if (off < error) { best = at; error = off; }
  }
  return best;
};
const strikeCentre = ({ match, act, run }, who) => {
  const at = centre(match(who));
  run(Math.max(0, Math.ceil((at - match(who).world.time) * 30)));
  act(who, 'strike', { round: match(who).state.round, at });
  run(20);
};

test('順番に1回ずつ打ち、見えた時刻で判定した結果が全員で一致する', () => {
  const room = open();
  const { act, run, agree, match } = room;
  act('a', 'start', { ai: false }); run(20);
  assert.deepEqual(agree().players, ['host', 'a']);
  act('a', 'strike', { round: 0, at: match('a').world.time }); run(20); // 順番ではない
  assert.deepEqual(agree().struck, []);
  strikeCentre(room, 'host');
  assert.equal(agree().results.host[0], 'perfect');
  assert.equal(match('a').turn, 'a');
  strikeCentre(room, 'a');
  assert.equal(agree().results.a[0], 'perfect');
  assert.equal(agree().round, 1);
  assert.ok(agree().scores.a > 100);
});

test('打たない人は2周で見送り、待つ間は送信しない', () => {
  const { act, run, agree, stats } = open();
  act('host', 'start', { ai: false }); run(20);
  const before = stats.messages;
  run(30 * 6);
  assert.ok(stats.messages - before < 5, `待つ間の送信 ${stats.messages - before} 件`);
  run(30 * 3);
  assert.equal(agree().results.host[0], 'miss');
  run(30 * 8 * 2 * ROUNDS);
  assert.equal(agree().phase, 'finished');
  assert.equal(agree().winner, 'draw');
});

test('途中参加者にも進行が届き、退出した人を待たない', () => {
  const room = open();
  const { act, run, agree, join, leave, screens } = room;
  act('host', 'start', { ai: false }); run(20);
  strikeCentre(room, 'host');
  join('b'); run(40);
  assert.deepEqual(agree().players, ['host', 'a']);
  leave('a'); delete screens.a; run(20);
  assert.deepEqual(agree().players, ['host']);
  assert.equal(agree().round, 1);
  assert.equal(agree().nextAt, null);
});

test('AIは自分の番に打ち、席を外せば進行が続く', () => {
  const room = open();
  const { act, run, agree } = room;
  act('a', 'start', { ai: false }); run(20);
  act('host', 'seatAI', true); run(20);
  strikeCentre(room, 'host');
  strikeCentre(room, 'a');
  run(30 * 9);
  assert.ok(agree().results[AI_ID][0]);
  assert.equal(agree().round, 1);
  act('host', 'seatAI', false); run(20);
  assert.deepEqual(agree().players, ['host', 'a']);
});

test('AIは最後まで打ち、当たりも外れもある', () => {
  const solo = createScreen(place => place(ID, new MeteorMatch(), { prompts: false }));
  const match = solo.service.get(ID), kinds = new Set();
  solo.tick();
  solo.service.perform(ID, 'start', { ai: true });
  for (let i = 0; i < 30 * 200 && match.state.phase !== 'finished'; i++) {
    solo.tick();
    const { last } = match.state;
    if (last?.id === AI_ID) kinds.add(last.kind);
  }
  assert.equal(match.state.phase, 'finished');
  assert.equal(match.state.winner, AI_ID);
  assert.ok(kinds.has('hit') || kinds.has('perfect'));
  assert.ok(kinds.size > 1);
});

test('1人では時間切れがなく、10ラウンドで終わる', () => {
  const screens = { host: createScreen(place => place(ID, new MeteorMatch(), { prompts: false })) };
  const match = () => screens.host.service.get(ID);
  const run = ticks => { for (let i = 0; i < ticks; i++) screens.host.tick(); };
  const act = (_who, name, value) => { screens.host.service.perform(ID, name, value); };
  run(1); act('host', 'start', { ai: false }); run(30 * 60);
  assert.equal(match().state.round, 0);
  for (let i = 0; i < ROUNDS; i++) strikeCentre({ match, act, run }, 'host');
  assert.equal(match().state.phase, 'finished');
  assert.ok(match().state.scores.local > 2000);
  act('host', 'start', { ai: false }); run(2);
  assert.equal(match().state.scores.local, 0);
});
