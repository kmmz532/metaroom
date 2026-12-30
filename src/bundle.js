// script タグで読み込む単一ファイル版（metaroom.min.js）の入口。
// 中身は通常の入口 src/index.js と同じで、加えて THREE と
// スクリーン／ホログラムの生成関数を同梱する。アバター読み込み
// （createAvatarLoader）も通常の入口から入る。
// デフォルトアバター一覧は含めない（別タグ metaroom-default-avatars.min.js）。
// 見た目（標準HUDなど）は別ファイル metaroom.min.css として出るので、
// 使う側は <link> で読み込む（JS には埋め込まない）。
//   <link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
//   <script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
//   <script>
//     const app = Metaroom.createMetaroom({ title: 'my room' });
//     const player = Metaroom.createPlayer(app); // タッチ操作と毎フレーム更新は既定オン
//     app.start();
//   </script>
//
// script版だけ、既定プラグインの組（src/default-plugins.js）が入る。
// Core自体はプラグイン0個でも動く土台のままで、npm版・sampleは自分で選ぶ。
// 外す・設定する・全部切る指定は createMetaroom の plugins で書く:
//   plugins: { exclude: ['chat'] }
//   plugins: { options: { multiplayer: { idPrefix: 'my-room-' } } }
//   plugins: { defaults: false }
import './bundle.css';

import standardAssets, { shaders as standardShaders } from 'virtual:metaroom-assets';
import { createMetaroom as createCoreMetaroom } from './app.js';
import { coreModules } from './bundle-modules.js';
import { createPlayer as createCorePlayer } from './player/player.js';
import {
  DEFAULT_PLUGIN_IDS,
  defaultRoomScope,
  installDefaultPlugins,
  validateDefaultPluginOptions
} from './default-plugins.js';
import { normalizePluginsOption } from './plugin-url.js';
import { createPlayerControlPlugin } from './plugins/player-control/plugin.js';
import debug from './plugins/debug/index.js';
import emotes, { lang as emotesLang } from './plugins/emotes/index.js';
import gamepad from './plugins/gamepad/index.js';
import { lang as gamepadLang } from './plugins/gamepad/lang/index.js';
import command from './plugins/command/index.js';
import chatMarkdown from './plugins/chat-markdown/index.js';
import chat, { lang as chatLang } from './plugins/chat/index.js';
import multiplayer, { lang as multiplayerLang } from './plugins/multiplayer/index.js';
import settings from './plugins/settings/index.js';
import photo from './plugins/photo/index.js';
import help from './plugins/help/index.js';
import menu from './plugins/menu/index.js';
import audio from './plugins/audio/index.js';
import avatarLoader from './plugins/avatar-loader/index.js';
import stairs from './plugins/stairs/index.js';
import vr from './plugins/vr/index.js';
import * as avatarCustomize from './plugins/avatar-customize/index.js';
import * as avatarCustomizeDialog from './plugins/avatar-customize/dialog.js';
import * as avatarPicker from './plugins/avatar-picker/index.js';
import * as emoteCustomize from './plugins/emote-customize/index.js';
import * as expressionCustomize from './plugins/expression-customize/index.js';

export * from './index.js';
export * as THREE from 'three';
export { createScreen } from './plugins/screen/surface.js';
export { createHologram } from './plugins/hologram/index.js';
// npm版では metaroom/plugins/… から読む標準のプラグインと部品
export { default as portalPlugin } from './plugins/portal/index.js';
export { default as shadersPlugin } from './plugins/shaders/index.js';
export { Door, DoorView } from './plugins/objects/door.js';
export { Keypad, KeypadView } from './plugins/objects/keypad.js';
export { Carrier, Holdable } from './plugins/objects/holdable.js';
export { Rolling } from './plugins/objects/rolling.js';
export { DEFAULT_PLUGIN_IDS };

// 既定では入らないが、player を渡して登録できる標準プラグインも含める
const modules = Object.freeze({
  ...coreModules,
  'metaroom/plugins/avatar-customize': avatarCustomize,
  'metaroom/plugins/avatar-customize/dialog.js': avatarCustomizeDialog,
  'metaroom/plugins/avatar-picker': avatarPicker,
  'metaroom/plugins/emote-customize': emoteCustomize,
  'metaroom/plugins/expression-customize': expressionCustomize
});
export { modules };

const installers = new WeakMap();

function defaultDefinitions() {
  const scope = defaultRoomScope(globalThis.location?.pathname ?? '/');
  return [
    { id: 'debug', create: (options) => debug(options) },
    { id: 'emotes', create: (options) => emotes(options), lang: emotesLang },
    { id: 'gamepad', create: (options) => gamepad(options), lang: gamepadLang },
    { id: 'command', create: (options) => command(options) },
    { id: 'chat-markdown', create: (options) => chatMarkdown(options) },
    {
      id: 'chat',
      lang: chatLang,
      create: (options, app) => chat({ toolbar: app.frame, ...options })
    },
    { id: 'settings', create: (options) => settings(options) },
    { id: 'help', create: (options) => help(options) },
    { id: 'menu', create: (options) => menu(options) },
    { id: 'audio', create: (options) => audio(options) },
    { id: 'stairs', create: (options) => stairs(options) },
    { id: 'photo', afterPlayer: true, create: (options) => photo(options) },
    { id: 'avatar-loader', afterPlayer: true, create: (options) => avatarLoader(options) },
    { id: 'vr', afterPlayer: true, create: (options) => vr(options) },
    {
      id: 'multiplayer',
      lang: multiplayerLang,
      afterPlayer: true,
      create: (options, app) =>
        multiplayer({
          toolbar: app.frame,
          // 同じページの人同士が同じ部屋に入り、別ページと混ざらない既定値。
          // options で上書きできる（ページを移す場合は idPrefix の明示を推奨）
          idPrefix: `metaroom-${scope}-`,
          nameStorageKey: `metaroom-${scope}:player-name`,
          sharePreferenceKey: `metaroom-${scope}:avatar-sharing:v1`,
          ...options
        })
    }
  ];
}

export function createMetaroom(options = {}) {
  const { load, exclude, defaults, options: defaultOptions } = normalizePluginsOption(
    options.plugins ?? []
  );
  validateDefaultPluginOptions({ defaults, exclude, options: defaultOptions });
  // 従来の menuKey / menu.button / menu.items は menu プラグインの設定として受け付ける
  // （plugins.options.menu が優先）
  const { menuKey, menu: menuOptions = {}, ...coreOptions } = options;
  const { button: menuButton, items: menuItems, ...coreMenuOptions } = menuOptions;
  const menuPluginOptions = {
    ...(menuKey !== undefined ? { key: menuKey } : {}),
    ...(menuButton !== undefined ? { buttonId: menuButton } : {}),
    ...(menuItems !== undefined ? { items: menuItems } : {}),
    ...defaultOptions.menu
  };
  const app = createCoreMetaroom({
    ...coreOptions,
    // 標準の足音と効果音。同じ名前を渡せば差し替えられる
    assets: { ...standardAssets, ...coreOptions.assets },
    shaders: { ...standardShaders, ...coreOptions.shaders },
    menu: coreMenuOptions,
    plugins: { load, exclude }
  });
  if (!defaults) {
    app.defaultPlugins = Object.freeze([]);
    app.pendingDefaultPlugins = Object.freeze([]);
    return app;
  }
  for (const id of exclude)
    if (!DEFAULT_PLUGIN_IDS.includes(id))
      console.warn(
        `[metaroom] plugins.exclude の ${id} は既定プラグインではありません` +
          `（既定は ${DEFAULT_PLUGIN_IDS.join('・')}）。` +
          '後から同じ id のプラグインを登録しようとすると理由付きエラーになります'
      );
  const installer = installDefaultPlugins(app, defaultDefinitions(), {
    exclude,
    options: { ...defaultOptions, menu: menuPluginOptions }
  });
  installers.set(app, installer);
  // 既定で入る id（multiplayer は createPlayer の直後に入るので、
  // 入るまでは pendingDefaultPlugins にも出る）
  app.defaultPlugins = installer.ids;
  app.defaultPluginErrors = installer.errors;
  Object.defineProperty(app, 'pendingDefaultPlugins', {
    enumerable: true,
    get: () => installer.pendingIds()
  });
  return app;
}

export function createPlayer(app, options = {}) {
  const player = createCorePlayer(app, options);
  const installer = installers.get(app);
  if (installer) {
    installer.installAfterPlayer();
    const dispose = player.dispose.bind(player);
    let disposed = false;
    player.dispose = () => {
      if (disposed) return false;
      disposed = true;
      installer.uninstallAfterPlayer();
      return dispose();
    };
  }
  return player;
}

// player-control プラグイン形でも、既定の multiplayer が入るようにする
export const playerControlPlugin = createPlayerControlPlugin(createPlayer);
