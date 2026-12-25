import assert from 'node:assert/strict';
import test from 'node:test';
import { createPluginHost, loadPlugins } from '../src/plugins.js';
import { createPluginUrlLoader, normalizePluginsOption, normalizePluginUrlSpec } from '../src/plugin-url.js';

const baseUrl = 'https://example.com/room/index.html';

function loaderWith(modules, host = createPluginHost({})) {
  const requested = [];
  const loader = createPluginUrlLoader(host, {
    baseUrl,
    importModule: async (url) => {
      requested.push(url);
      if (!(url in modules)) throw new Error('404');
      return modules[url];
    }
  });
  return { host, loader, requested };
}

test('URLのdefault export（関数）からプラグインを読み込み、optionsを渡す', async () => {
  const seen = [];
  const { host, loader } = loaderWith({
    'https://example.com/plugins/hello.js': {
      default: (options) => ({
        id: 'hello',
        setup(context, setupOptions) {
          seen.push(options, setupOptions);
          return { greet: () => `hi ${context.id}` };
        }
      })
    }
  });
  const result = await loader.loadPlugin('https://example.com/plugins/hello.js', { name: 'x' });
  assert.equal(result.id, 'hello');
  assert.equal(result.url, 'https://example.com/plugins/hello.js');
  assert.equal(result.api.greet(), 'hi hello');
  assert.deepEqual(seen, [{ name: 'x' }, { name: 'x' }]);
  assert.equal(host.plugins.get('hello'), result.api);
});

test('プラグインそのもの・名前付きexport・相対URLも読める', async () => {
  const { loader, requested } = loaderWith({
    'https://example.com/room/plugins/a.js': {
      plugin: { id: 'a', setup: () => ({}) }
    },
    'https://example.com/room/b.js': {
      createPlugin: () => ({ id: 'b', setup: () => ({}) })
    }
  });
  assert.equal((await loader.loadPlugin('./plugins/a.js')).id, 'a');
  assert.equal((await loader.loadPlugin({ url: 'b.js' })).id, 'b');
  assert.deepEqual(requested, [
    'https://example.com/room/plugins/a.js',
    'https://example.com/room/b.js'
  ]);
});

test('複数は書いた順に読み込み、requiresを満たす', async () => {
  const order = [];
  const make = (id, requires) => ({
    default: () => ({ id, requires, setup: () => order.push(id) })
  });
  const { loader } = loaderWith({
    'https://example.com/first.js': make('first'),
    'https://example.com/second.js': make('second', ['first'])
  });
  const results = await loader.loadPlugins([
    'https://example.com/first.js',
    { url: 'https://example.com/second.js', options: {} }
  ]);
  assert.deepEqual(results.map((r) => r.id), ['first', 'second']);
  assert.deepEqual(order, ['first', 'second']);
});

test('同じURLは1回だけ読み込む', async () => {
  const { loader, requested } = loaderWith({
    'https://example.com/once.js': { default: { id: 'once', setup: () => ({}) } }
  });
  const [a, b] = await Promise.all([
    loader.loadPlugin('https://example.com/once.js'),
    loader.loadPlugin('/once.js')
  ]);
  assert.equal(a, b);
  assert.deepEqual(requested, ['https://example.com/once.js']);
});

test('非同期setupの完了を待ってから返す', async () => {
  let finish;
  const { loader } = loaderWith({
    'https://example.com/slow.js': {
      default: {
        id: 'slow',
        setup: () => new Promise((resolve) => { finish = () => resolve({ ready: true }); })
      }
    }
  });
  const promise = loader.loadPlugin('https://example.com/slow.js');
  await new Promise((resolve) => setTimeout(resolve, 0));
  finish();
  assert.equal((await promise).api.ready, true);
});

test('安全でないURL・不正な指定は理由付きで弾く', async () => {
  const { loader, requested } = loaderWith({});
  for (const spec of [
    'javascript:alert(1)',
    'data:text/javascript,export default {}',
    'http://example.com/plugin.js',
    'https://user:pass@example.com/plugin.js',
    '',
    { url: 'https://example.com/a.js', option: {} },
    { url: 'https://example.com/a.js', options: [] }
  ])
    await assert.rejects(loader.loadPlugin(spec), /プラグインを読み込めませんでした/);
  assert.deepEqual(requested, []);
  // 開発用のlocalhost httpは可
  assert.equal(
    normalizePluginUrlSpec('http://localhost:5173/plugin.js').url,
    'http://localhost:5173/plugin.js'
  );
});

test('複数指定は検証を先に行い、不正があればどれも読み込まない', async () => {
  const { host, loader, requested } = loaderWith({
    'https://example.com/ok.js': { default: { id: 'ok', setup: () => ({}) } }
  });
  await assert.rejects(
    loader.loadPlugins(['https://example.com/ok.js', 'http://example.com/bad.js']),
    /https/
  );
  assert.deepEqual(requested, []);
  assert.equal(host.plugins.has('ok'), false);
});

test('取得失敗・形の不正・重複idはURLと理由付きで失敗し、再試行できる', async () => {
  const modules = {
    'https://example.com/empty.js': {},
    'https://example.com/dup.js': { default: { id: 'dup', setup: () => ({}) } }
  };
  const { host, loader } = loaderWith(modules);
  await assert.rejects(
    loader.loadPlugin('https://example.com/missing.js'),
    /missing\.js.*モジュールの取得に失敗/
  );
  await assert.rejects(loader.loadPlugin('https://example.com/empty.js'), /default export/);
  host.use({ id: 'dup', setup: () => ({}) });
  await assert.rejects(loader.loadPlugin('https://example.com/dup.js'), /すでに登録/);
  // 失敗は覚えないので、直せば同じURLで再試行できる
  modules['https://example.com/missing.js'] = {
    default: { id: 'found', setup: () => ({}) }
  };
  assert.equal((await loader.loadPlugin('https://example.com/missing.js')).id, 'found');
});

test('plugins指定は配列形と { load, exclude } 形の両方を受け付ける', () => {
  assert.deepEqual(normalizePluginsOption(['./a.js']), {
    load: ['./a.js'], exclude: [], defaults: true, options: {}
  });
  assert.deepEqual(normalizePluginsOption({ exclude: ['chat', 'chat'] }), {
    load: [], exclude: ['chat'], defaults: true, options: {}
  });
  assert.deepEqual(
    normalizePluginsOption({ load: ['./a.js'], exclude: ['chat'] }),
    { load: ['./a.js'], exclude: ['chat'], defaults: true, options: {} }
  );
  assert.deepEqual(
    normalizePluginsOption({ defaults: false }),
    { load: [], exclude: [], defaults: false, options: {} }
  );
  assert.deepEqual(
    normalizePluginsOption({ options: { chat: { key: null } } }).options,
    { chat: { key: null } }
  );
  assert.throws(() => normalizePluginsOption({ excludes: [] }), /不明な項目/);
  assert.throws(() => normalizePluginsOption({ exclude: [1] }), /plugins\.exclude/);
  assert.throws(() => normalizePluginsOption('chat'), /plugins は/);
  // 文字列の 'false' は truthy なので、黙って既定プラグインが入らないよう弾く
  assert.throws(() => normalizePluginsOption({ defaults: 'false' }), /plugins\.defaults/);
  assert.throws(() => normalizePluginsOption({ options: [] }), /plugins\.options/);
  assert.throws(() => normalizePluginsOption({ options: 'chat' }), /plugins\.options/);
});

test('excludeしたプラグインは登録できず、既定一覧からは黙って外れる', async () => {
  const host = createPluginHost({}, { exclude: ['chat'] });
  assert.deepEqual(host.excludedPlugins, ['chat']);
  assert.equal(host.isExcluded('chat'), true);
  assert.throws(() => host.use({ id: 'chat', setup: () => ({}) }), /exclude で除外/);
  // まとめて読み込む既定一覧では、除外分は生成も登録もしない
  let generated = 0;
  const ids = loadPlugins(host, [
    { name: 'chat', module: { default: () => { generated++; return { id: 'chat', setup: () => ({}) }; } } },
    { name: 'hello', module: { default: () => ({ id: 'hello', setup: () => ({}) }) } }
  ]);
  assert.deepEqual(ids, ['hello']);
  assert.equal(generated, 0);
  // URLで明示指定しても、除外した id は理由付きで失敗する
  const { loader } = loaderWith(
    { 'https://example.com/chat.js': { default: { id: 'chat', setup: () => ({}) } } },
    host
  );
  await assert.rejects(loader.loadPlugin('https://example.com/chat.js'), /exclude で除外/);
});

test('プラグインそのものとURLを、混ぜて書いた順に登録する', async () => {
  const order = [];
  const make = (id, extra) => ({ id, setup: () => { order.push(id); return { id }; }, ...extra });
  const { host, loader } = loaderWith({ 'https://example.com/b.js': { default: () => make('b') } });
  const done = loader.loadPlugins([make('a'), 'https://example.com/b.js', make('c', { requires: ['b'] })]);
  // 同じ <script> の残り（createPlayer など）が終わってから登録する
  assert.deepEqual(order, []);
  const results = await done;
  assert.deepEqual(order, ['a', 'b', 'c']);
  assert.deepEqual(results.map(({ id, url }) => [id, url]), [['a', null], ['b', 'https://example.com/b.js'], ['c', null]]);
  assert.equal(host.plugins.get('a').id, 'a');
});

test('プラグインの渡し間違いと file:// は、直し方を知らせる', () => {
  function pluginCafe() { return { id: 'cafe', setup() {} }; }
  assert.throws(() => normalizePluginUrlSpec(pluginCafe), /pluginCafe\(\)/);
  assert.throws(() => normalizePluginUrlSpec({ id: 'cafe' }), /id と setup/);
  assert.throws(() => normalizePluginUrlSpec('./cafe.js', 'file:///C:/work/index.html'), /<script src=.*plugins: \[pluginCafe\(\)\]/);
});
