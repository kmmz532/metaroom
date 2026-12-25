import assert from 'node:assert/strict';
import test from 'node:test';
import { orderPlugins } from '../src/plugin-order.js';

test('依存するプラグインが先になる順に並べる', () => {
  const order = orderPlugins([
    { id: 'chat', requires: ['audio'] },
    { id: 'audio' },
    { id: 'emotes', optional: ['chat'] }
  ]);
  assert.deepEqual(order.map((item) => item.id), ['audio', 'chat', 'emotes']);
});

test('一覧にない requires・optional は無視する（別途登録される場合がある）', () => {
  assert.deepEqual(
    orderPlugins([{ id: 'a', requires: ['elsewhere'], optional: ['missing'] }]).map((i) => i.id),
    ['a']
  );
});

test('循環は理由付きで弾く', () => {
  assert.throws(
    () => orderPlugins([{ id: 'a', requires: ['b'] }, { id: 'b', requires: ['a'] }]),
    /循環しています: a → b → a/
  );
});

test('id の重複と id なしは、黙って落とさず理由付きで弾く', () => {
  assert.throws(() => orderPlugins([{ id: 'a' }, { id: 'a' }]), /id が重複しています: a/);
  assert.throws(() => orderPlugins([{ name: 'a' }, { id: 'a' }]), /id が重複しています: a/);
  assert.throws(() => orderPlugins([{ requires: [] }]), /id（または name）が必要です/);
});
