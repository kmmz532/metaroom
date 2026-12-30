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

test('身長は汎用の円形レンジ項目で調整し、リセット項目も残す', () => {
  const calls = [];
  const avatar = {
    height: 1.56,
    heightScale: 1,
    baseHeight: 1.56,
    setHeightScale: (value) => calls.push(value),
    defaultIds: [],
    defaultName: () => '標準',
    availableParts: () => []
  };
  const items = avatarMenu(avatar);
  const height = items.find((item) => item.range);
  const reset = items.find((item) => item.label === 'heightReset');

  assert.equal(height.label, 'height');
  assert.equal(height.range.min, 0.6);
  assert.equal(height.range.max, 1.5);
  assert.equal(height.range.step, 0.001);
  assert.equal(height.range.value(), 1);
  assert.equal(height.range.format(1.2), '187 cm');
  height.range.onChange(1.2);
  reset.run();
  assert.deepEqual(calls, [1.2, 1]);
});

test('アバターのメニューで、標準・レガシー・読み込みを切り替える', () => {
  const calls = [];
  const avatar = {
    choice: 'a',
    height: 1.56,
    heightScale: 1,
    baseHeight: 1.56,
    setHeightScale() {},
    defaultIds: ['a', 'b'],
    defaultName: (id) => `名前${id}`,
    availableParts: () => [],
    reset: (id) => calls.push(id),
    pickFiles: () => calls.push('load')
  };
  const items = avatarMenu(avatar);
  const select = items.find((item) => item.label === 'avatarSelect');
  assert.equal(items.some((item) => item.label === 'parts'), false); // パーツのないアバターでは、パーツ表示を出さない
  const choices = select.children();
  assert.deepEqual(
    choices.map((c) => [c.label, c.active]),
    [
      ['名前a', true],
      ['名前b', false],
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
    height: 1.56,
    heightScale: 1,
    baseHeight: 1.56,
    setHeightScale() {},
    defaultIds: [],
    defaultName: () => '標準',
    availableParts: () => [{ index: 0, label: '帽子', visible: true }]
  };
  const items = avatarMenu(avatar);
  const select = items.find((item) => item.label === 'avatarSelect');
  const parts = items.find((item) => item.label === 'parts');
  assert.deepEqual(
    select.children().map((c) => c.label),
    ['標準', 'avatarLoad']
  );
  assert.equal(parts.children()[0].label, '帽子');
});

test('ツールの「初期位置に移動」は、respawn を呼ぶ', () => {
  const host = createPluginHost();
  let calls = 0;
  registerPlayerMenu({ host, t: (key) => key.split('.').pop(), emotes: () => null, sitState: {}, facePreview: { state: {} }, keyboardLock: { state: {} }, respawn: () => { calls += 1; } });
  menuItems(host.menu, 'tools').find((item) => item.label === 'respawn').run();
  assert.equal(calls, 1);
});
