import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPluginHost } from '../src/plugins.js';
import { menuItems, menuRoot, settingSections } from '../src/ui/menu-tree.js';

test('メニューは order 順に並び、子のグループと関数の項目を展開する', () => {
  const host = createPluginHost();
  host.menu.add('root', { label: '設定', order: 90 });
  host.menu.add('root', { label: 'ツール', menu: 'tools' });
  host.menu.add('root', { label: '隠す', visible: () => false });
  host.menu.add('tools', () => [{ label: 'A' }, { label: 'B', order: 10 }]);
  const root = menuRoot(host.menu, { hooks: host.hooks }).children();
  assert.deepEqual(root.map((item) => item.label), ['ツール', '設定']);
  assert.deepEqual(root[0].children().map((item) => item.label), ['B', 'A']);
  assert.deepEqual(menuItems(host.menu, 'none'), []);
});

test('設定の節は order 順に並ぶ', () => {
  const host = createPluginHost();
  host.settings.add({ id: 'data', order: 100 });
  host.settings.add({ id: 'plugin' });
  host.settings.add({ id: 'display', order: 10 });
  assert.deepEqual(settingSections(host.settings).map((s) => s.id), ['display', 'plugin', 'data']);
});
