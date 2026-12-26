import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PLUGIN_IDS,
  defaultRoomScope,
  installDefaultPlugins,
  validateDefaultPluginOptions
} from '../src/default-plugins.js';
import { createPluginHost } from '../src/plugins.js';

function fakeApp(exclude = []) {
  return { host: createPluginHost({}, { exclude }), frame: { toolbar: {} } };
}
const definition = (id, extra = {}) => ({
  id,
  create: (options) => ({ id, setup: () => ({ options }) }),
  ...extra
});

test('既定の組はチャット・マルチプレイ等で、multiplayerはplayer後に入る', () => {
  assert.deepEqual(DEFAULT_PLUGIN_IDS, [
    'debug', 'emotes', 'gamepad', 'command', 'chat-markdown', 'chat', 'settings', 'help', 'menu', 'audio', 'stairs', 'photo', 'avatar-loader', 'vr', 'multiplayer'
  ]);
  const app = fakeApp();
  const installer = installDefaultPlugins(app, [
    definition('chat'),
    definition('multiplayer', { afterPlayer: true })
  ]);
  assert.deepEqual(installer.ids, ['chat', 'multiplayer']);
  assert.equal(app.host.plugins.has('chat'), true);
  assert.equal(app.host.plugins.has('multiplayer'), false);
  assert.deepEqual(installer.pendingIds(), ['multiplayer']);
  installer.installAfterPlayer();
  assert.equal(app.host.plugins.has('multiplayer'), true);
  assert.deepEqual(installer.pendingIds(), []);
  // player破棄で外れ、作り直せば入れ直せる
  installer.uninstallAfterPlayer();
  assert.equal(app.host.plugins.has('multiplayer'), false);
  assert.deepEqual(installer.pendingIds(), ['multiplayer']);
  installer.installAfterPlayer();
  assert.equal(app.host.plugins.has('multiplayer'), true);
});

test('excludeした既定プラグインは生成も登録もされず、optionsが渡る', () => {
  const app = fakeApp(['chat']);
  let generated = 0;
  const installer = installDefaultPlugins(app, [
    { id: 'chat', create: () => { generated++; return { id: 'chat', setup: () => ({}) }; } },
    definition('multiplayer', { afterPlayer: true })
  ], { exclude: ['chat'], options: { multiplayer: { idPrefix: 'my-' } } });
  assert.deepEqual(installer.ids, ['multiplayer']);
  assert.equal(generated, 0);
  installer.installAfterPlayer();
  assert.deepEqual(app.host.plugins.get('multiplayer').options, { idPrefix: 'my-' });
  assert.throws(
    () => app.host.use({ id: 'chat', setup: () => ({}) }),
    /exclude で除外/
  );
});

test('既定でないidへのoptions・defaults:falseとの併用・excludeとの併用は理由付きエラー', () => {
  assert.throws(
    () => validateDefaultPluginOptions({ options: { shaders: {} } }),
    /shaders は既定プラグインではありません/
  );
  assert.throws(
    () => validateDefaultPluginOptions({ defaults: false, options: { chat: {} } }),
    /defaults: false/
  );
  assert.throws(
    () => validateDefaultPluginOptions({ exclude: ['chat'], options: { chat: {} } }),
    /両方にあります/
  );
  assert.throws(() => validateDefaultPluginOptions({ defaults: 'yes' }), /true か false/);
  assert.throws(() => validateDefaultPluginOptions({ options: { chat: [] } }), /オブジェクト/);
});

test('既定で入ったプラグインの再登録は起動を止めず、既定分が残る', () => {
  const app = fakeApp();
  let setups = 0;
  installDefaultPlugins(app, [
    { id: 'stairs', create: () => ({ id: 'stairs', setup: () => { setups++; return { from: 'default' }; } }) },
    definition('multiplayer', { afterPlayer: true })
  ]);
  // 文書どおり改めて登録するページでもエラーにならない（setupは二度走らない）
  assert.doesNotThrow(() =>
    app.host.use({ id: 'stairs', setup: () => { setups++; return { from: 'manual' }; } })
  );
  assert.equal(setups, 1);
  assert.equal(app.host.plugins.get('stairs').from, 'default');
  // 既定でないプラグインの二重登録は今までどおり理由付きエラー
  app.host.use({ id: 'mine', setup: () => ({}) });
  assert.throws(() => app.host.use({ id: 'mine', setup: () => ({}) }), /すでに登録/);
  // 既定分を外した後なら自分の物を登録し直せる
  app.host.unload('stairs');
  app.host.use({ id: 'stairs', setup: () => ({ from: 'manual' }) });
  assert.equal(app.host.plugins.get('stairs').from, 'manual');
});

test('既定の接続先はページのパスで決まり、別ページと混ざらない', () => {
  assert.equal(defaultRoomScope('/room/'), defaultRoomScope('/room/'));
  assert.notEqual(defaultRoomScope('/room/'), defaultRoomScope('/other/'));
});

test('既定プラグイン1つの失敗で残りは入り、理由が残る', () => {
  const app = fakeApp();
  const installer = installDefaultPlugins(app, [
    { id: 'chat', create: () => { throw new Error('boom'); } },
    definition('multiplayer', { afterPlayer: true })
  ]);
  assert.equal(app.host.plugins.has('chat'), false);
  assert.equal(installer.errors.length, 1);
  assert.equal(installer.errors[0].id, 'chat');
  installer.installAfterPlayer();
  assert.equal(app.host.plugins.has('multiplayer'), true);
});
