import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedActions, decisionMessages, interpretDecision, parseDecision } from '../plugins/ai-companion/decision.js';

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

test('direct shelter commitments preserve the model selection even if farther away', () => {
  const facts = { danger: true, stamina: 98, shelters: [{ id: 3, distance: 20.5 }, { id: 7, distance: 12.1 }, { id: 11, distance: 3.9 }] };
  assert.deepEqual(interpretDecision('I will move to shelter 3.', facts), {
    action: 'hide-3', candidate: 'hide-3', format: 'intent', rejection: null,
    shelterDistance: 20.5, nearestShelterDistance: 3.9
  });
  assert.equal(parseDecision('I will hide in shelter 11.', facts), 'hide-11');
  assert.equal(interpretDecision('I will move to shelter 4.', facts).rejection, 'not-allowed');
  for (const raw of ['I might move to shelter 3.', 'I will not move to shelter 3.', 'I will move to shelter 3 or 11.', 'Shelter 3 is far away.', 'I will move to shelter 3. Actually, shelter 11.']) {
    assert.equal(parseDecision(raw, facts), null, raw);
  }
  assert.match(decisionMessages(facts)[0].content, /smallest distance/);
  assert.equal(JSON.parse(decisionMessages(facts)[1].content).actionMeanings['hide-11'], 'Move to known shelter 11 (3.9 m)');
});

test('unambiguous intent grammar does not accept alternatives or incidental mentions', () => {
  const facts = { doors: [{ id: 'C' }] };
  assert.equal(parseDecision('I will search for the key.', facts), 'search');
  assert.equal(parseDecision('I will follow my companion.', facts), 'follow');
  assert.equal(parseDecision('I will rest.', facts), 'rest');
  for (const raw of ['search or follow', 'rest, or search', 'I will search and follow', 'I will not rest', 'I might search', 'search because I would rather rest', 'search because I should follow']) {
    assert.equal(parseDecision(raw, facts), null, raw);
  }
});

test('experimental modes request one output format, without conflicting instructions', () => {
  const facts = { danger: true, shelters: [{ id: 11, distance: 3.9 }] };
  assert.match(decisionMessages(facts, 'choice')[0].content, /Return only the number/);
  assert.match(decisionMessages(facts, 'json')[0].content, /Return only a JSON object/);
  for (const mode of ['choice', 'json']) assert.doesNotMatch(decisionMessages(facts, mode)[0].content, /Return only the selected action/);
  assert.equal(interpretDecision('1', facts, 'choice').format, 'number');
  assert.equal(interpretDecision('2', facts, 'choice').rejection, 'not-allowed');
  assert.equal(interpretDecision('{"action":"hide-11"}', facts, 'json').format, 'json');
});

test('logged prose with exactly one action is accepted without a retry', () => {
  const facts = { doors: Array.from('ABCDEF', id => ({ id })) };
  for (const [raw, action] of [
    ['Perform the search for the key.', 'search'],
    ['Survey.', 'search'],
    ['Follow me.', 'follow'],
    ['Action taken: **follow**  \n*Reason*: As per perception, the companion is currently', 'follow'],
    ['Check Door E for potential exploration. Doors A-F are partially open, focusing on E gives priority as it aligns with the proximity to the objective.', 'inspect-e'],
    ['Search for the key. Search here first.', 'search']
  ]) assert.equal(parseDecision(raw, facts), action, raw);
  assert.equal(interpretDecision('Perform the search for the key.', facts).format, 'mention');
  assert.equal(interpretDecision('Survey.', facts).format, 'alias');
  const danger = { danger: true, shelters: [{ id: 15, distance: 45.7 }, { id: 32, distance: 2.6 }] };
  assert.equal(parseDecision('Moving to shelter 15.', danger), 'hide-15');
  assert.equal(parseDecision('Moving to shelter 16.', danger), null);
});

test('mention fallback rejects conflicting candidates, unsafe guesses and partial words', () => {
  const facts = { doors: [{ id: 'C' }, { id: 'E' }] };
  for (const raw of ['Search or follow.', 'Maybe search.', 'Do not search.', 'I cannot follow.', 'I didn’t search.', 'Should I search?', 'Search or', 'research is interesting', 'rest-room is nearby', 'Search and inspect-F.', 'Check Door E or C.', 'Check Door E and check Door C.', '{"action":"search","reason":"follow"}', '{"action":"search"']) {
    assert.equal(parseDecision(raw, facts), null, raw);
  }
  assert.deepEqual(interpretDecision('search or follow', facts).candidates, ['search', 'follow']);
  assert.equal(interpretDecision('search or follow', facts).rejection, 'ambiguous-action');
  assert.equal(interpretDecision('Maybe search.', facts).rejection, 'uncertain-action');
  assert.equal(interpretDecision('Check Door F.', facts).rejection, 'not-allowed');
  const danger = { danger: true, shelters: [{ id: 15 }, { id: 32 }] };
  for (const raw of ['Moving to shelter 15 or 32.', 'Moving to shelter 15. Actually, shelter 32.', 'hide-15 because shelter 32 is closer.', 'Shelter 15 is nearby.', 'Moving to shelter 150.']) assert.equal(parseDecision(raw, danger), null, raw);
});
