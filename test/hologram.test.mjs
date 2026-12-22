import test from 'node:test';
import assert from 'node:assert/strict';
import { choiceRects, hitChoice } from '../src/plugins/hologram/index.js';

test('hologram choices are laid out without overlap and hit-tested by UV', () => {
  const rects = choiceRects(4);
  assert.equal(rects.length, 4);
  for (let i = 1; i < rects.length; i++)
    assert.ok(rects[i].y >= rects[i - 1].y + rects[i - 1].height);
  assert.equal(hitChoice(rects, 0.5, rects[0].y + rects[0].height / 2), 0);
  assert.equal(hitChoice(rects, 0.5, rects[3].y + rects[3].height / 2), 3);
  assert.equal(hitChoice(rects, 0.01, 0.5), -1);
  assert.equal(hitChoice(rects, 0.5, 0.1), -1);
  assert.deepEqual(choiceRects(0), []);
  assert.throws(() => choiceRects(-1), /non-negative/);
});
