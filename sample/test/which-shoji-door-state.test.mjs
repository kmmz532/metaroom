import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createShojiRun } from '../plugins/which-shoji/game.js';
import { updateShojiDoor, shojiDoorPassable } from '../rooms/which-shoji/door-state.js';
import { chapterAt } from '../rooms/which-shoji/layout.js';

test('prematurely opening the final numbered shoji never unlocks the path or prevents retry', () => {
  const room = 12, run = createShojiRun(73, room), plan = run.plan[room];
  const first = plan.crests.indexOf(plan.order[0]), final = plan.crests.indexOf(plan.clue);
  const door = { correct: true, open: true, amount: 1, confirmed: false, timeout: chapterAt(room).wrongSeconds };
  assert.equal(run.select(room, final), 'wrong');
  assert.equal(updateShojiDoor(door, false, false, .1), true);
  assert.equal(shojiDoorPassable(door, false), false);
  run.tick(6, { room });
  updateShojiDoor(door, false, false, 6);
  assert.equal(door.open, false);
  assert.equal(run.sequenceStep(room), 0);
  assert.equal(run.select(room, first), 'seal');
  for (const crest of plan.order.slice(1)) assert.equal(run.select(room, plan.crests.indexOf(crest)), crest === plan.clue ? 'correct' : 'seal');
  updateShojiDoor(door, true, false, .1);
  assert.equal(door.open, true);
  assert.equal(shojiDoorPassable(door, true), true);
});

test('a previously selected seal closes when the sequence resets and remains selectable', () => {
  const door = { open: true, amount: 1, confirmed: true, timeout: 0 };
  assert.equal(updateShojiDoor(door, false, false, .1), false);
  assert.equal(door.open, false);
  assert.equal(shojiDoorPassable(door, false), false);
  updateShojiDoor(door, false, true, .1);
  assert.equal(door.open, true);
  assert.equal(door.confirmed, true);
  assert.equal(shojiDoorPassable(door, false), false);
});
