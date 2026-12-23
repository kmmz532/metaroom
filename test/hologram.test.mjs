import test from 'node:test';
import assert from 'node:assert/strict';
import {
  choiceRects, hitChoice, hologramLayout, hitRect, normalizeHologramContent
} from '../src/plugins/hologram/index.js';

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

test('hologram layout puts choices in columns and actions below without overlap', () => {
  const { choices, actions } = hologramLayout(4, 1, 2);
  assert.equal(choices[0].y, choices[1].y);
  assert.ok(choices[1].x > choices[0].x);
  assert.ok(choices[2].y > choices[0].y);
  const lastChoiceBottom = Math.max(...choices.map((r) => r.y + r.height));
  assert.ok(actions[0].y >= lastChoiceBottom);
  assert.equal(hitRect(actions, 0.5, actions[0].y + actions[0].height / 2), 0);
  assert.throws(() => hologramLayout(4, 1, 0), /columns/);
});

test('hologram content declares choice states and actions, rejecting bad declarations', () => {
  const content = normalizeHologramContent({
    title: '問題', columns: 2,
    choices: ['A', { label: 'B', state: 'correct' }, { label: 'C', state: 'mine' },
      { label: 'D', state: 'disabled' }],
    actions: [{ id: 'next', label: '次へ' }]
  });
  assert.deepEqual(content.choices.map((c) => c.state),
    ['normal', 'correct', 'mine', 'disabled']);
  assert.deepEqual(content.actions, [{ id: 'next', label: '次へ', disabled: false }]);
  assert.throws(() => normalizeHologramContent({ choices: [{ label: 'A', state: 'x' }] }), /state/);
  assert.throws(() => normalizeHologramContent({ actions: [{ label: '次へ' }] }), /id/);
  assert.throws(() => normalizeHologramContent({ choices: [{}] }), /label/);
});
