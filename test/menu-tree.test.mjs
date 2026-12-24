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

test('設定の節はフック settings:sections で消す・書き換えられる', () => {
  const host = createPluginHost();
  host.settings.add({ id: 'quality', order: 10, label: '映像' });
  host.settings.add({ id: 'keys', order: 40, label: 'キー設定' });
  host.settings.add({ id: 'debug', order: 999, label: 'デバッグ' });
  host.hooks.filter('settings:sections', (sections) =>
    sections
      .filter((section) => section.id !== 'debug')
      .map((section) => section.id === 'keys' ? { ...section, label: '操作キー', order: 5 } : section));
  const sections = settingSections(host.settings, host.hooks);
  assert.deepEqual(sections.map((s) => s.id), ['keys', 'quality']);
  assert.equal(sections[0].label, '操作キー');
  // 登録そのものは変わらない（フックを外せば戻る）
  assert.deepEqual(settingSections(host.settings).map((s) => s.id), ['quality', 'keys', 'debug']);
});

test('settings:sections の不正な戻り値は理由付きエラー', () => {
  const host = createPluginHost();
  host.settings.add({ id: 'quality', order: 10 });
  host.hooks.filter('settings:sections', () => null);
  assert.throws(() => settingSections(host.settings, host.hooks), /配列/);
  const host2 = createPluginHost();
  host2.settings.add({ id: 'quality', order: 10 });
  host2.hooks.filter('settings:sections', (sections) => [...sections, { id: 'quality' }]);
  assert.throws(() => settingSections(host2.settings, host2.hooks), /重複/);
});
