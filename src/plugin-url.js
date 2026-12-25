// URLで配布されたプラグイン（ESモジュール）を読み込む。
//
// プラグイン側の形は通常のプラグインと同じで、default export に
// プラグインそのもの（{ id, setup }）か、それを返す関数を置く。
// 名前付き export の plugin / createPlugin でもよい。
//
//   export default function myPlugin(options = {}) {
//     return { id: 'my-plugin', setup(context) { /* ... */ } };
//   }
//
// URLの代わりに、手元のプラグインをそのまま並べることもできる（読み込みは要らない）。
// 普通の <script src> で読んだプラグインはこの形で渡すため、file:// で開いたページでも使える。
//   plugins: [pluginCafe(), 'https://example.com/other-plugin.js']
//
// 読み込んだコードはページと同じ権限で動く。サンドボックスではないので、
// 信頼できるURLだけを指定すること。別オリジンのモジュールにはCORS許可が要る。

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function loadError(url, reason, cause) {
  const error = new Error(`プラグインを読み込めませんでした (${url}): ${reason}`, { cause });
  error.code = 'plugin-load-failed';
  error.url = url;
  return error;
}

// 指定（文字列URLか { url, options }）を検証して、解決済みURLとoptionsにする。
// プラグインそのもの（{ id, setup }）は { plugin } にして返す
export function normalizePluginUrlSpec(spec, baseUrl) {
  if (typeof spec === 'function')
    throw new Error(`プラグイン ${spec.name} は、呼び出した結果を渡してください: ${spec.name || 'myPlugin'}()`);
  if (spec && typeof spec === 'object' && ('setup' in spec || 'id' in spec)) {
    if (!spec.id || typeof spec.setup !== 'function') throw new Error('プラグインには id と setup が必要です');
    return { plugin: spec };
  }
  let url;
  let options = {};
  if (typeof spec === 'string') {
    url = spec;
  } else if (spec && typeof spec === 'object' && !Array.isArray(spec)) {
    const unknown = Object.keys(spec).filter((key) => key !== 'url' && key !== 'options');
    if (unknown.length)
      throw loadError(String(spec.url ?? ''), `不明な項目 ${unknown.join('・')} があります（url と options だけ）`);
    url = spec.url;
    options = spec.options ?? {};
  }
  if (typeof url !== 'string' || !url.trim())
    throw loadError(String(url ?? ''), 'URL（文字列）が必要です');
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw loadError(url, 'options はオブジェクトで指定してください');

  const base = baseUrl ?? globalThis.document?.baseURI ?? globalThis.location?.href;
  let resolved;
  try {
    resolved = new URL(url, base);
  } catch (cause) {
    throw loadError(url, 'URLとして読めません', cause);
  }
  if (resolved.username || resolved.password)
    throw loadError(resolved.href, '認証情報を含むURLは使えません');
  const localHttp = resolved.protocol === 'http:' && LOCAL_HOSTS.has(resolved.hostname);
  if (resolved.protocol === 'file:')
    throw loadError(
      resolved.href,
      'ファイルから直接開いたページでは、URLのプラグインを読み込めません。' +
        '<script src="ファイル名"> で読み込み、plugins: [pluginCafe()] のように渡してください'
    );
  if (resolved.protocol !== 'https:' && !localHttp)
    throw loadError(
      resolved.href,
      'https のURL（開発時は localhost の http も可）だけ読み込めます。' +
        '相対URLを使う場合はページを https か localhost で配信してください'
    );
  return { url: resolved.href, options };
}

// createMetaroom の plugins 指定を { load, exclude } にそろえる。
// 配列はプラグインかURLの一覧。オブジェクト形では、入れるもの（load）と
// 除外するプラグイン id（exclude）を分けて書ける。
//   plugins: [pluginCafe(), './my-plugin.js']
//   plugins: { load: [pluginCafe()], exclude: ['chat'] }
//   plugins: { exclude: ['chat'] }  // 除外だけ
// script版では defaults（既定プラグインの組を入れるか。既定 true）と
// options（{ 既定プラグインid: 設定 }）も書ける。Core自体は既定の組を持たない。
export function normalizePluginsOption(plugins = []) {
  if (Array.isArray(plugins)) return { load: plugins, exclude: [], defaults: true, options: {} };
  if (!plugins || typeof plugins !== 'object')
    throw new Error('createMetaroom: plugins はプラグインかURLの配列、または { load, exclude, defaults, options } で指定してください');
  const unknown = Object.keys(plugins).filter(
    (key) => !['load', 'exclude', 'defaults', 'options'].includes(key)
  );
  if (unknown.length)
    throw new Error(
      `createMetaroom: plugins の不明な項目 ${unknown.join('・')} があります（load・exclude・defaults・options だけ）`
    );
  const load = plugins.load ?? [];
  if (!Array.isArray(load))
    throw new Error('createMetaroom: plugins.load はプラグインかURL（文字列か { url, options }）の配列で指定してください');
  const exclude = plugins.exclude ?? [];
  if (!Array.isArray(exclude) || exclude.some((id) => typeof id !== 'string' || !id.trim()))
    throw new Error('createMetaroom: plugins.exclude はプラグインid（文字列）の配列で指定してください');
  if (plugins.defaults !== undefined && typeof plugins.defaults !== 'boolean')
    throw new Error('createMetaroom: plugins.defaults は true か false で指定してください');
  const options = plugins.options ?? {};
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error('createMetaroom: plugins.options は { プラグインid: 設定 } のオブジェクトで指定してください');
  return {
    load,
    exclude: [...new Set(exclude.map((id) => id.trim()))],
    defaults: plugins.defaults ?? true,
    options
  };
}

// 軽い版（metaroom-core.min.js）向けの plugins 指定の整形。
// 既定プラグインの組を持たないので、defaults: true や options は
// 全部入り版（metaroom.min.js）への案内付きで理由付きエラーにする。
// defaults: false は「既定なし」の明示としてそのまま通す（全部入り版から
// 軽い版へ差し替えても書き換えが要らない）。load・exclude は共通。
export function normalizeCorePluginsOption(plugins = []) {
  const { load, exclude, options } = normalizePluginsOption(plugins);
  if (plugins && typeof plugins === 'object' && !Array.isArray(plugins)) {
    if ('defaults' in plugins && plugins.defaults !== false)
      throw new Error(
        'createMetaroom: plugins.defaults は全部入り版（metaroom.min.js）だけの指定です' +
          '（軽い版 metaroom-core.min.js は既定プラグインを持ちません）'
      );
    if (options && Object.keys(options).length)
      throw new Error(
        'createMetaroom: plugins.options は全部入り版（metaroom.min.js）だけの指定です' +
          '（軽い版 metaroom-core.min.js は既定プラグインを持ちません）'
      );
  }
  return { load, exclude };
}

function pluginFromModule(module, options, url) {
  const candidate = module?.default ?? module?.plugin ?? module?.createPlugin;
  if (candidate == null)
    throw loadError(url, 'default export（プラグインか、それを返す関数）がありません');
  let plugin;
  try {
    plugin = typeof candidate === 'function' ? candidate(options) : candidate;
  } catch (cause) {
    throw loadError(url, `プラグインの生成に失敗しました: ${cause?.message ?? cause}`, cause);
  }
  if (!plugin?.id || typeof plugin.setup !== 'function')
    throw loadError(url, 'プラグインには id と setup が必要です');
  // 言語ファイルだけ名前付き export している形にも合わせる
  if (module.lang && !plugin.lang) plugin = { ...plugin, lang: module.lang };
  return plugin;
}

// host にURLプラグインを読み込む道具を作る。
// importModule / baseUrl / isDisposed はテストや組み込み先で差し替えるためのもの。
export function createPluginUrlLoader(host, { importModule, baseUrl, isDisposed } = {}) {
  if (!host || typeof host.use !== 'function')
    throw new Error('createPluginUrlLoader: プラグインホストが必要です');
  const loadModule = importModule ?? ((url) => import(/* @vite-ignore */ url));
  const loaded = new Map(); // 解決済みURL → 読み込みのPromise（同じURLは1回だけ）

  async function usePlugin(plugin) {
    host.use(plugin);
    await (typeof host.ready === 'function' ? host.ready(plugin.id) : undefined);
    return { id: plugin.id, url: null, api: host.plugins.get(plugin.id) };
  }

  async function loadOne({ url, options }) {
    if (isDisposed?.()) throw loadError(url, 'アプリは終了しています');
    let module;
    try {
      module = await loadModule(url);
    } catch (cause) {
      throw loadError(
        url,
        `モジュールの取得に失敗しました（URL・CORS・ネットワークを確認）: ${cause?.message ?? cause}`,
        cause
      );
    }
    if (isDisposed?.()) throw loadError(url, 'アプリは終了しています');
    const plugin = pluginFromModule(module, options, url);
    try {
      host.use(plugin, options);
      // 非同期setupの完了まで待ってから返す（失敗もここで分かる）
      await (typeof host.ready === 'function' ? host.ready(plugin.id) : undefined);
    } catch (cause) {
      throw loadError(url, cause?.message ?? String(cause), cause);
    }
    if (!host.plugins.has(plugin.id))
      throw loadError(url, '読み込み中にプラグインが外されました');
    return { id: plugin.id, url, api: host.plugins.get(plugin.id) };
  }

  // 1つ読み込む。戻り値は { id, url, api }。同じURLの再指定は読み込み済みの結果を返す
  function loadPlugin(spec, options) {
    let normalized;
    try {
      normalized = normalizePluginUrlSpec(
        options === undefined ? spec : { url: spec, options },
        baseUrl
      );
    } catch (error) {
      return Promise.reject(error);
    }
    if (normalized.plugin) return usePlugin(normalized.plugin);
    const existing = loaded.get(normalized.url);
    if (existing) return existing;
    const promise = loadOne(normalized);
    loaded.set(normalized.url, promise);
    // 失敗したら覚えない（直して再試行できる）
    promise.catch(() => {
      if (loaded.get(normalized.url) === promise) loaded.delete(normalized.url);
    });
    return promise;
  }

  // 複数を書いた順に読み込む（requires は先に書いたものから満たす）。
  // 指定の検証は全部先に行い、1つでも不正ならどれも読み込まない
  async function loadPluginsFromUrls(specs) {
    if (!Array.isArray(specs))
      throw loadError('', 'プラグインの指定は配列で渡してください');
    const normalized = specs.map((spec) => normalizePluginUrlSpec(spec, baseUrl));
    const results = [];
    // URLの場合と順番をそろえる。同じ <script> の createPlayer が終わってから登録する
    await null;
    for (const spec of normalized) {
      if (isDisposed?.()) break;
      results.push(await loadPlugin(spec.plugin ?? spec));
    }
    return results;
  }

  return { loadPlugin, loadPlugins: loadPluginsFromUrls };
}
