import assert from 'node:assert/strict';
import test from 'node:test';
import { scaredMouth } from '../sample/plugins/surprised/scared-mouth.js';

test('the scared mouth never leaves room for the resting smile, and trembles', () => {
  const seen = new Set();
  for (let time = 0; time < 3; time += 0.04)
    for (const open of [0.25, 0.5, 0.7, 0.95]) {
      const { mouthO, mouthFrown } = scaredMouth({ open, time });
      assert.ok(Math.abs(mouthO + mouthFrown - 1) < 1e-9);
      assert.ok(mouthO > 0 && mouthFrown >= 0);
      seen.add(mouthO.toFixed(2));
    }
  assert.ok(seen.size > 20);
  assert.deepEqual(scaredMouth({ open: 0.5, time: 1, tremble: 0 }), scaredMouth({ open: 0.5, time: 2, tremble: 0 }));
});

test('the scared mouth only uses parts the avatar has', () => {
  const only = (id) => Object.keys(scaredMouth({ open: 0.5, has: (part) => part === id }));
  assert.deepEqual(only('mouthO'), ['mouthO']);
  assert.deepEqual(only('mouthOpen'), ['mouthOpen']);
  assert.deepEqual(only('none'), []);
});
