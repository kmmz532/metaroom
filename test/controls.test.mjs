import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createControls } from '../src/input/controls.js';
import { createHooks, createRegistries } from '../src/plugins.js';

function setup(saved = {}) {
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  const log = [];
  registries.register('keybind', 'jump', { key: 'Space', label: 'ジャンプ', group: '移動' });
  registries.register('command', 'jump', () => log.push('jump'));
  let stored = null;
  const controls = createControls({ registries, hooks, load: () => saved, save: (v) => (stored = v) });
  return { hooks, registries, controls, log, stored: () => stored };
}

test('登録したキーで command を実行する', () => {
  const { controls, log } = setup();
  assert.equal(controls.dispatch({ code: 'Space' }), 'jump');
  assert.deepEqual(log, ['jump']);
});

test('後から登録したキーも使え、重複は空きキーに置き換える', () => {
  const { registries, controls } = setup({ menu: 'KeyR' });
  registries.register('keybind', 'menu', { key: 'Space', label: 'メニュー' });
  assert.equal(controls.bindings.menu, 'KeyR');
  registries.register('keybind', 'chat', { key: 'Space', label: 'チャット' });
  assert.notEqual(controls.bindings.chat, 'Space');
  assert.deepEqual(controls.groups(), [['移動', ['jump']], ['', ['menu', 'chat']]]);
});

test('割り当てを入れ替えて保存し、初期値に戻せる', () => {
  const { registries, controls, stored } = setup();
  registries.register('keybind', 'menu', { key: 'KeyR', label: 'メニュー' });
  assert.equal(controls.setBinding('menu', 'Space'), 'jump');
  assert.equal(controls.bindings.jump, 'KeyR');
  assert.equal(stored().menu, 'Space');
  controls.resetBindings();
  assert.equal(controls.bindings.menu, 'KeyR');
});

test('キーを変えても、今は登録されていない操作の割り当てを残す', () => {
  const { controls, stored } = setup({ vote: 'KeyV' });
  controls.setBinding('jump', 'KeyJ');
  assert.deepEqual(stored(), { vote: 'KeyV', jump: 'KeyJ' });
  controls.resetBindings();
  assert.deepEqual(stored(), { jump: 'Space' });
});
