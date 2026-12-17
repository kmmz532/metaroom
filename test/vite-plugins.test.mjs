import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { orderPlugins } from '../src/plugin-order.js';
import { listAvatars } from '../src/vite/avatars.js';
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

function avatarFolder(files) {
  const dir = mkdtempSync(join(tmpdir(), 'metaroom-avatars-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}
const summary = (dir) => listAvatars(dir).map(({ file: _, ...avatar }) => avatar);

test('avatars.json がなければ、VRM をファイル名の順に並べる', () => {
  const dir = avatarFolder({ 'b.vrm': '', 'a.VRM': '', 'note.txt': '' });
  assert.deepEqual(summary(dir), [
    { id: 'a', name: 'a' },
    { id: 'b', name: 'b' }
  ]);
  assert.deepEqual(listAvatars(join(dir, 'missing')), []);
});

test('avatars.json の順・表示名・身長を反映し、ファイルのない項目を除く', () => {
  const settings = { c: { name: 'シー', height: 1.2 }, gone: { name: 'なし' }, a: {} };
  const dir = avatarFolder({ 'a.vrm': '', 'b.vrm': '', 'c.vrm': '', 'avatars.json': JSON.stringify(settings) });
  assert.deepEqual(summary(dir), [
    { id: 'c', name: 'シー', height: 1.2 },
    { id: 'a', name: 'a' },
    { id: 'b', name: 'b' }
  ]);
});

test('標準アバターの選択で使う id と同じファイル名を知らせる', () => {
  assert.throws(() => listAvatars(avatarFolder({ 'legacy.vrm': '' })), /legacy\.vrm/);
});

test('avatars.json の誤りを、ファイル名を付けて知らせる', () => {
  for (const text of ['{', '[]', '{"a":"x"}', '{"a":{"height":"1.5"}}', '{"a":{"name":1}}'])
    assert.throws(() => listAvatars(avatarFolder({ 'avatars.json': text })), /avatars\.json/);
});
