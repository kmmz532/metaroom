import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adjustableExpressions,
  collectExpressions,
  getLocalExpressionInput,
  limitExpressionWeights,
  setCustomExpression,
  setExpression
} from '@metaroom/avatar/avatar-expression-state.js';

const vrm = (...names) => ({ expressionManager: { getExpression: (name) => (names.includes(name) ? {} : null) } });

test('同じ部位の重みの合計は1を超えない', () => {
  const limited = limitExpressionWeights({ eyeSmile: 1, eyeAngry: 1, browUp: 1, mouthSmile: 0.5 });
  assert.deepEqual(limited, { eyeSmile: 0.5, eyeAngry: 0.5, browUp: 1, mouthSmile: 0.5 });
  assert.deepEqual(limitExpressionWeights({ wink: 1, winkRight: 1 }), { wink: 1, winkRight: 1 });
});

test('カスタマイズした表情は、選んでいる間だけ、アバターにある部分に反映する', () => {
  collectExpressions({}, vrm('happy', 'eyeSmile', 'aa'));
  assert.deepEqual(
    adjustableExpressions().map(({ id }) => id),
    ['mouthOpen', 'eyeSmile']
  );
  setCustomExpression({ eyeSmile: 0.4, browUp: 1 });
  assert.deepEqual(getLocalExpressionInput().face, {});
  setExpression('custom');
  assert.deepEqual(getLocalExpressionInput().face, { eyeSmile: 0.4 });
  setExpression('custom');
  assert.deepEqual(getLocalExpressionInput().face, {});
  collectExpressions({}, vrm('happy', 'aa'));
  assert.deepEqual(
    adjustableExpressions().map(({ id }) => id),
    ['joy', 'mouthOpen']
  );
  collectExpressions(null, null);
});
