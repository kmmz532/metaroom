// script版の既定プラグインの組。
//
// Core（src/app.js の createMetaroom）はプラグイン0個でも動く土台に留め、
// 「HTMLを貼れば部屋として使える」ための既定の組は script版の入口
// （src/bundle.js）だけが入れる。npm版・sampleは今までどおり自分で選ぶ。
//
// 既定に入れる基準:
//   - どの部屋でも要る（チャット・コマンド・マルチプレイ・入力・デバッグ）
//   - 部屋の素材や配置に依存しない（shadersは見た目、
//     avatar-customize等はplayerと保存先の判断が要るので入れない。
//     audioは素材が無くてもURLの音・音量設定・共有再生が動くので入れる。
//     標準の足音と効果音は、script版の入口が素材として渡す）
//   - 引数なしで正しく動く。設定が要るものは plugins.options で渡せる
//
// photo・avatar-loader・vr・multiplayer は context.player が要るため、createMetaroom の時点では入れず
// createPlayer の直後に入れる（afterPlayer）。それまでは pending として見える。

export const DEFAULT_PLUGIN_IDS = Object.freeze([
  'debug',
  'emotes',
  'gamepad',
  'command',
  'chat-markdown',
  'chat',
  'settings',
  'help',
  'menu',
  'audio',
  'stairs',
  'photo',
  'avatar-loader',
  'vr',
  'multiplayer'
]);

// 同じページを開いた人同士が同じ部屋に入れるよう、既定の接続先は
// ページのパスから決める。別ページの部屋と混ざらないためのもの。
// ページを移しても招待コードを保ちたい場合は
// plugins.options.multiplayer.idPrefix を明示する。
export function defaultRoomScope(pathname = '/') {
  let hash = 0x811c9dc5;
  for (const char of String(pathname)) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

// plugins オプションのうち既定の組に関わる指定を検証する。
// 画面を作る前に呼ぶことで、指定ミスで半端なアプリを残さない。
export function validateDefaultPluginOptions({ defaults = true, exclude = [], options = {} } = {}) {
  if (typeof defaults !== 'boolean')
    throw new Error('createMetaroom: plugins.defaults は true か false で指定してください');
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error('createMetaroom: plugins.options は { プラグインid: 設定 } で指定してください');
  const unknown = Object.keys(options).filter((id) => !DEFAULT_PLUGIN_IDS.includes(id));
  if (unknown.length)
    throw new Error(
      `createMetaroom: plugins.options の ${unknown.join('・')} は既定プラグインではありません` +
        `（既定は ${DEFAULT_PLUGIN_IDS.join('・')}）`
    );
  for (const [id, value] of Object.entries(options))
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error(`createMetaroom: plugins.options.${id} はオブジェクトで指定してください`);
  if (!defaults && Object.keys(options).length)
    throw new Error('createMetaroom: plugins.defaults: false のとき plugins.options は使えません');
  const excludedWithOptions = Object.keys(options).filter((id) => exclude.includes(id));
  if (excludedWithOptions.length)
    throw new Error(
      `createMetaroom: ${excludedWithOptions.join('・')} は exclude と plugins.options の両方にあります`
    );
  return { defaults, exclude, options };
}

// definitions: [{ id, create(options, app) -> plugin, lang?, afterPlayer? }]
// 既定で入る id（除外分を除く）と、player生成後に入れる処理を返す。
export function installDefaultPlugins(app, definitions, { exclude = [], options = {} } = {}) {
  validateDefaultPluginOptions({ exclude, options });
  const excluded = new Set(exclude);
  const active = definitions.filter(({ id }) => !excluded.has(id));
  const ids = Object.freeze(active.map(({ id }) => id));
  const pending = new Set(active.filter(({ afterPlayer }) => afterPlayer).map(({ id }) => id));

  const errors = [];
  const originalUse = app.host.use.bind(app.host);
  const install = ({ id, create, lang }) => {
    if (app.host.plugins.has(id)) {
      pending.delete(id);
      return false;
    }
    try {
      const plugin = create(options[id] ?? {}, app);
      if (plugin?.id !== id)
        throw new Error(`既定プラグイン ${id} の生成結果の id が ${plugin?.id} になっています`);
      originalUse(lang && !plugin.lang ? { ...plugin, lang } : plugin, options[id] ?? {});
    } catch (error) {
      // 既定プラグイン1つの失敗で部屋全体が起動しない・真っ暗になるのを防ぐ。
      // 理由はコンソールと errors に残し、残りの既定プラグインは入れる。
      errors.push({ id, error });
      console.error(`[metaroom] default plugin ${id} failed:`, error);
      pending.delete(id);
      return false;
    }
    pending.delete(id);
    return true;
  };

  for (const definition of active.filter(({ afterPlayer }) => !afterPlayer)) install(definition);

  // 既定で入ったプラグインを、作る側が改めて host.use しても起動を止めない。
  // （例: script版で stairs が既定に入った後、文書どおり stairsPlugin() を
  // 登録するページ。既定分がそのまま使われ、後からの登録は無視される）
  // 既定でないプラグインの二重登録は、今までどおり理由付きエラー。
  // 既定分を unload した後なら、自分の物を登録し直せる。
  const activeIds = new Set(ids);
  app.host.use = (plugin, pluginOptions) => {
    if (plugin?.id && activeIds.has(plugin.id) && app.host.plugins.has(plugin.id)) {
      console.warn(
        `[metaroom] プラグイン ${plugin.id} は既定プラグインとして登録済みのため、再登録を無視しました`
      );
      return app.host;
    }
    return originalUse(plugin, pluginOptions);
  };

  return {
    ids,
    errors,
    pendingIds: () => Object.freeze([...pending]),
    // createPlayer の直後に呼ぶ。playerが要る既定プラグインを入れる。
    installAfterPlayer() {
      for (const definition of active.filter(({ afterPlayer }) => afterPlayer)) install(definition);
    },
    // playerを破棄するとき、playerに結び付いた既定プラグインを先に外す。
    // 次に createPlayer すれば入れ直せる。
    uninstallAfterPlayer() {
      for (const { id } of active.filter(({ afterPlayer }) => afterPlayer)) {
        if (app.host.plugins.has(id)) app.host.unload(id);
        pending.add(id);
      }
    }
  };
}
