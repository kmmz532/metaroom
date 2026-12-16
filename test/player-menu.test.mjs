import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerPlayerMenu } from '../src/player/player-menu.js';
import { createPluginHost } from '../src/plugins.js';
import { menuItems } from '../src/ui/menu-tree.js';

function avatarMenu(avatar) {
  const host = createPluginHost();
  registerPlayerMenu({ host, t: (key, { id = '' } = {}) => key.split('.').pop() + id, avatar, emotes: () => null, sitState: {}, keyboardLock: { state: {} } });
  return menuItems(host.menu, 'root')
    .find((item) => item.label === 'avatar')
    .children();
}

test('アバターのメニューで、標準・レガシー・読み込みを切り替える', () => {
  const calls = [];
  const avatar = {
    choice: 'a',
    defaultIds: ['a', 'b'],
    availableParts: () => [],
    reset: (id) => calls.push(id),
    pickFiles: () => calls.push('load')
  };
  const [select, ...rest] = avatarMenu(avatar);
  assert.equal(rest.length, 0); // パーツのないアバターでは、パーツ表示を出さない
  const choices = select.children();
  assert.deepEqual(
    choices.map((c) => [c.label, c.active]),
    [
      ['avatarDefaulta', true],
      ['avatarDefaultb', false],
      ['avatarLegacy', false],
      ['avatarLoad', false]
    ]
  );
  for (const choice of choices) choice.run();
  assert.deepEqual(calls, ['b', 'legacy', 'load']); // 表示中のものは選び直さない
});

test('標準のモデルがないときはレガシーを分けず、パーツがあればパーツ表示を出す', () => {
  const avatar = {
    choice: 'custom',
    defaultIds: [],
    availableParts: () => [{ index: 0, label: '帽子', visible: true }]
  };
  const [select, parts] = avatarMenu(avatar);
  assert.deepEqual(
    select.children().map((c) => c.label),
    ['avatarDefault', 'avatarLoad']
  );
  assert.equal(parts.children()[0].label, '帽子');
});
