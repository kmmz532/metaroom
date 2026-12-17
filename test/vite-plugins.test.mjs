import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderPlugins } from '../src/plugin-order.js';
import { readPluginInfo } from '../src/vite/plugins.js';

test('index.js から id・requires・optional を読む', () => {
  const info = readPluginInfo(`export default function a() {
  return { id: 'carry', requires: ['furniture'], optional: ['multiplayer', "audio"], setup() {} };
}`);
  assert.deepEqual(info, { id: 'carry', requires: ['furniture'], optional: ['multiplayer', 'audio'] });
});

test('依存するプラグインが先になる順に並べる', () => {
  const order = orderPlugins([
    { name: 'carry', id: 'furniture-carry', requires: ['furniture'], optional: ['multiplayer'] },
    { name: 'multiplayer', id: 'multiplayer', requires: [], optional: [] },
    { name: 'furniture', id: 'furniture', requires: [], optional: [] }
  ]);
  assert.deepEqual(
    order.map((item) => item.name),
    ['furniture', 'multiplayer', 'carry']
  );
});

test('依存の循環を知らせる', () => {
  assert.throws(
    () =>
      orderPlugins([
        { name: 'a', id: 'a', requires: ['b'], optional: [] },
        { name: 'b', id: 'b', requires: ['a'], optional: [] }
      ]),
    /循環/
  );
});
