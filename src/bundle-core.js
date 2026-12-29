// script タグで読み込む軽い版（metaroom-core.min.js）の入口。
// 全部入り版 metaroom.min.js（src/bundle.js）との違いは、既定プラグインの
// 組（debug・chat・multiplayer など）を含まないことだけ。公開API・THREE・
// スクリーン／ホログラム・CSS（metaroom.min.css 共通）は同じ。
// プラグインは URL 指定（plugins: ['./my-plugin.js']）や host.use で自分で足す。
//   <link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
//   <script src="https://kmmz.jp/metaroom/metaroom-core.min.js"></script>
import './bundle.css';

import { createMetaroom as createCoreMetaroom } from './app.js';
import { coreModules } from './bundle-modules.js';
import { normalizeCorePluginsOption } from './plugin-url.js';

export * from './index.js';
export * as THREE from 'three';
export { coreModules as modules };
export { createScreen } from './plugins/screen/surface.js';
export { createHologram } from './plugins/hologram/index.js';
// npm版では metaroom/plugins/… から読む標準のプラグインと部品
export { default as portalPlugin } from './plugins/portal/index.js';
export { Door, DoorView } from './plugins/objects/door.js';
export { Keypad, KeypadView } from './plugins/objects/keypad.js';
export { Holdable } from './plugins/objects/holdable.js';
export { Carrier } from './plugins/objects/carrier.js';
export { Rolling } from './plugins/objects/rolling.js';

// 全部入り版と同じ形で見えるよう、既定プラグインは空の一覧を出す
export const DEFAULT_PLUGIN_IDS = Object.freeze([]);

export function createMetaroom(options = {}) {
  const plugins = normalizeCorePluginsOption(options.plugins ?? []);
  const app = createCoreMetaroom({ ...options, plugins });
  app.defaultPlugins = Object.freeze([]);
  app.pendingDefaultPlugins = Object.freeze([]);
  return app;
}
