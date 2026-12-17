import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRun, needsKey, ROOM_COUNT } from '../sample/plugins/night-hotel/game.js';

test('ordinary doors and key rooms', () => {
  const run = createRun();
  run.enter(1);
  assert.equal(run.canAdvance(), true);
  run.enter(2);
  assert.equal(needsKey(2), true);
  assert.equal(run.canAdvance(), false);
  run.state.key = true;
  assert.equal(run.canAdvance(), true);
});

test('the presence gives a warning and hiding survives', () => {
  const run = createRun();
  run.enter(3);
  assert.equal(run.canAdvance(), false);
  run.tick(3.5);
  assert.equal(run.state.phase, 'warning');
  run.state.hidden = true;
  run.tick(6);
  assert.equal(run.state.phase, 'passing');
  run.tick(2.5);
  assert.equal(run.state.phase, 'safe');
  assert.equal(run.canAdvance(), false);
  run.state.hidden = false;
  assert.equal(run.canAdvance(), true);
});

test('failure, retry and final door', () => {
  const run = createRun();
  run.enter(3);
  run.tick(3.5);
  run.tick(6);
  run.tick(2.5);
  assert.equal(run.state.phase, 'failed');
  run.enter(1);
  assert.equal(run.state.phase, 'safe');
  assert.equal(run.finish(), false);
  run.enter(ROOM_COUNT);
  run.state.key = true;
  run.state.hidden = true;
  run.tick(3.5);
  run.tick(6);
  run.tick(2.5);
  run.state.hidden = false;
  assert.equal(run.finish(), true);
  assert.equal(run.state.phase, 'complete');
});
