import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../test/support/entity-room.mjs';
import { AI_ID, createMarble, PegMatch, ROUNDS, SLOT_W, SLOTS, stepMarble, TURN_LIMIT, W } from '../rooms/ai-test-room/peg-match.js';

const ID = 'peg';
const open = options => {
  const room = createRoom(place => place(ID, new PegMatch(), { prompts: false }), options);
  const act = (who, name, value) => { room.screens[who].service.perform(ID, name, value); };
  const agree = () => {
    const states = Object.values(room.screens).map(screen => screen.state(ID));
    for (const state of states) assert.deepEqual(state, states[0]);
    return states[0];
  };
  return { ...room, act, agree, turn: () => room.screens.host.service.get(ID).turn };
};

test('交代で落とし、玉が落ちた場所の得点が全員で一致する', () => {
  const { act, run, agree, turn } = open();
  act('a', 'start', { ai: false }); run(20);
  assert.deepEqual(agree().players, ['host', 'a']);
  act('a', 'drop', 0); run(20); // 順番ではない
  assert.equal(agree().count, 0);
  const scores = { host: 0, a: 0 };
  for (let i = 0; i < ROUNDS * 2; i++) {
    const who = i % 2 ? 'a' : 'host';
    assert.equal(turn(), who);
    act(who, 'drop', i % 5); run(20);
    const { last } = agree();
    // 画面で落とす玉も、同じ場所に入る
    const marble = createMarble(last.aim, last.seed);
    while (!stepMarble(marble));
    assert.equal(Math.floor((marble.u + W / 2) / SLOT_W), last.slot);
    scores[who] += SLOTS[last.slot];
  }
  assert.deepEqual(agree().scores, scores);
  assert.equal(turn(), null);
  act('host', 'start', { ai: false }); run(20);
  assert.deepEqual(agree().scores, { host: 0, a: 0 });
});

test('途中参加者にも進行が届き、退出した人を待たない', () => {
  const { act, run, agree, turn, join, leave, screens } = open();
  act('host', 'start', { ai: false }); run(20);
  act('host', 'drop', 2); run(20);
  join('b'); run(40);
  assert.equal(agree().count, 1);
  assert.equal(turn(), 'a');
  leave('a'); delete screens.a; run(20);
  assert.equal(turn(), 'host');
});

test('時間内に落とさない人は試合から外れ、1人なら待ち続ける', () => {
  const { act, run, agree, turn } = open();
  act('host', 'start', { ai: false }); run(20);
  act('host', 'drop', 2); run(20);
  assert.equal(turn(), 'a');
  run(30 * (TURN_LIMIT + 1));
  assert.deepEqual(agree().players, ['host']);
  run(30 * TURN_LIMIT * 2);
  assert.equal(turn(), 'host');
});

test('AIは最もよい落とし口を選び、現れなければ試合を終える', () => {
  const { act, run, agree, turn } = open({ guests: [] });
  act('host', 'start', { ai: true }); run(5);
  let total = 0;
  for (let i = 0; i < ROUNDS - 1; i++) {
    act('host', 'drop', 0); run(5);
    act('host', 'dropForAI'); run(5);
    assert.equal(agree().last.id, AI_ID);
    total += SLOTS[agree().last.slot];
  }
  assert.ok(total >= ROUNDS - 1);
  act('host', 'drop', 0); run(5);
  assert.equal(turn(), AI_ID);
  act('host', 'end'); run(5);
  assert.equal(turn(), null);
});
