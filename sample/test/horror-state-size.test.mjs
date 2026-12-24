import test from 'node:test';
import assert from 'node:assert/strict';
import { eventProblem, GUEST_EVENT_LENGTH } from '../../src/plugins/multiplayer/event-message.js';
import { createShojiRun } from '../plugins/which-shoji/game.js';

// 全部屋を調べ、全員が持ち物と明かりを持つ、最も長い状態に近い進行
function longRun() {
  const run = createShojiRun(4294967295, 0, 'hard');
  const state = run.snapshot();
  const rooms = run.plan.map((_, room) => room);
  const people = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(letter => letter.repeat(36));
  Object.assign(state, {
    next: rooms.length - 1, visited: rooms, blackouts: rooms, cursed: rooms,
    searched: rooms.map(room => [room, [0, 1, 2]]), wrongs: rooms.map(room => [room, 2]),
    openedContainers: rooms.filter(room => run.plan[room].loot || run.plan[room].mode === 'key').map(room => [room, [0, 1, 2]]),
    bags: people.map(id => [id, ['charm', 'talisman', 'lantern', 'herb']]),
    lanterns: people.map(id => [id, 34.123456789012]), stowedLanterns: people
  });
  assert.equal(run.applySnapshot(state), true);
  return run.snapshot();
}

test('the ryokan state reaches guests from the first room to the longest run', () => {
  const event = state => ({ name: 'which-shoji:state', data: { seq: 9999, s: state } });
  const first = event(createShojiRun(1).snapshot());
  assert.ok(JSON.stringify(first.data).length > GUEST_EVENT_LENGTH, 'even the first state is longer than a guest event');
  assert.equal(eventProblem(first, true), null);
  assert.equal(eventProblem(event(longRun()), true), null);
});

test('guest events stay short, and invalid names are rejected', () => {
  assert.match(eventProblem({ name: 'x', data: 'a'.repeat(600) }, false), /長すぎ/);
  assert.equal(eventProblem({ name: 'x', data: 'a'.repeat(400) }, false), null);
  assert.ok(eventProblem({ name: 'bad name' }, true));
});
