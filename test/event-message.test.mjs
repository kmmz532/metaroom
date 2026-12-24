import test from 'node:test';
import assert from 'node:assert/strict';
import { eventProblem, GUEST_EVENT_LENGTH, HOST_EVENT_LENGTH } from '../src/plugins/multiplayer/event-message.js';

test('出来事の長さは、送り主がHostか参加者かで上限が異なる', () => {
  const event = (length) => ({ name: 'sample:state', data: 'a'.repeat(length - 2) });
  assert.equal(eventProblem(event(GUEST_EVENT_LENGTH), false), null);
  assert.match(eventProblem(event(GUEST_EVENT_LENGTH + 1), false), /長すぎ/);
  assert.equal(eventProblem(event(HOST_EVENT_LENGTH), true), null);
  assert.match(eventProblem(event(HOST_EVENT_LENGTH + 1), true), /長すぎ/);
});

test('名前が不正な出来事と、JSON にできない内容を断る', () => {
  const loop = {};
  loop.self = loop;
  assert.ok(eventProblem({ name: 'bad name' }, true));
  assert.ok(eventProblem({ name: 'loop', data: loop }, true));
  assert.equal(eventProblem({ name: 'empty' }, false), null);
});
