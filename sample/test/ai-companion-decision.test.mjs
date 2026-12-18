import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedActions, decisionMessages, parseDecision } from '../plugins/ai-companion/decision.js';

test('only observed doors are valid decisions', () => {
  const facts = { doors: [{ id: 'C' }] };
  assert.deepEqual(allowedActions(facts), ['search', 'follow', 'rest', 'inspect-c']);
  assert.equal(parseDecision('**inspect-C** Because it is unexplored.', facts), 'inspect-c');
  assert.equal(parseDecision('inspect-F', facts), null);
  assert.equal(parseDecision('I might search', facts), null);
  assert.equal(parseDecision('searching', facts), null);
});

test('danger decisions only accept known shelters', () => {
  const facts = { danger: true, shelters: [{ id: 12 }] };
  assert.equal(parseDecision('hide-12', facts), 'hide-12');
  assert.equal(parseDecision('hide-13', facts), null);
  assert.equal(parseDecision('search', facts), null);
});

test('decision prompt separates memory and observations', () => {
  const facts = { goal: 'advance', stamina: 100, previousDecision: 'search', recentResults: [{ action: 'search', result: 'failed' }], doors: [] };
  const input = JSON.parse(decisionMessages(facts)[1].content);
  assert.equal(input.goal, 'advance');
  assert.equal(input.perception.stamina, 100);
  assert.equal(input.memory.previousDecision, 'search');
  assert.deepEqual(input.allowedActions, ['search', 'follow', 'rest']);
});

test('decision prompt requests a direct action rather than an explanation', () => {
  const [system] = decisionMessages({ doors: [] });
  assert.match(system.content, /Return only the selected action/);
});

test('accept explicit labeled and JSON decisions without guessing from reasoning', () => {
  const facts = { doors: [{ id: 'C' }] };
  assert.equal(parseDecision('selectedAction: "search"', facts), 'search');
  assert.equal(parseDecision('{"action":"inspect-c"}', facts), 'inspect-c');
  assert.equal(parseDecision('selectedAction: "inspect-f"', facts), null);
  assert.equal(parseDecision('I might search', facts), null);
  assert.equal(parseDecision('selectedAction: "search" or follow', facts), null);
  assert.equal(parseDecision('{"action":"search","selectedAction":"follow"}', facts), null);
});

test('accept formatting variation but reject ambiguous labeled decisions', () => {
  const facts = { doors: [{ id: 'C' }] };
  assert.equal(parseDecision('Selected Action: **INSPECT-C**', facts), 'inspect-c');
  assert.equal(parseDecision('Final action: `search`', facts), 'search');
  assert.equal(parseDecision('"follow"', facts), 'follow');
  assert.equal(parseDecision('Decision: search or follow', facts), null);
  assert.equal(parseDecision('Do not search', facts), null);
  assert.equal(parseDecision('Action: inspect-f', facts), null);
});

test('numbered decision maps only to offered choices', () => {
  const facts = { doors: [{ id: 'C' }] };
  assert.equal(parseDecision('4', facts, 'choice'), 'inspect-c');
  assert.equal(parseDecision('5', facts, 'choice'), null);
  assert.equal(parseDecision('4', facts), null);
  assert.equal(JSON.parse(decisionMessages(facts, 'choice')[1].content).choices[3].action, 'inspect-c');
});
