import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sameWeights } from '../src/plugins/expression-customize/weights.js';
import { createPresetStore } from '../src/ui/presets.js';

const items = new Map();
globalThis.localStorage = { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
const open = () => createPresetStore({ storageKey: 'test', valid: (value) => typeof value === 'string' });

test('プリセットを登録・上書き・削除し、次に開いたときに読み込む', () => {
  const store = open();
  const a = store.save({ name: 'あ', value: '1' });
  const b = store.save({ name: 'い', value: '2' });
  assert.notEqual(a.id, b.id);
  store.save({ ...a, name: 'う'.repeat(50), value: '3' });
  assert.deepEqual(
    open()
      .list()
      .map(({ name, value }) => [name, value]),
    [
      ['う'.repeat(20), '3'],
      ['い', '2']
    ]
  );
  store.remove(a.id);
  assert.deepEqual(open().list(), [b]);
});

test('読み込めない値のプリセットを除く', () => {
  items.set('metaroom:test', JSON.stringify([null, { id: 'x', name: 'x', value: 1 }, { id: 'y', name: 'y', value: 'z' }]));
  assert.deepEqual(
    open()
      .list()
      .map(({ id }) => id),
    ['y']
  );
});

test('表情の重みは、0 の項目の有無にかかわらず比べる', () => {
  assert.equal(sameWeights({ mouthTriangle: 1 }, { mouthTriangle: 1, browUp: 0 }), true);
  assert.equal(sameWeights({ mouthTriangle: 1 }, { mouthTriangle: 0.5 }), false);
});
