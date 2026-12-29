import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DEFAULT_AVATAR_MODELS,
  defaultAvatarModels
} from '../src/avatar/default-models.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('bundle entry re-exports the public entry plus THREE/screen/hologram', () => {
  const entry = read('src/bundle.js');
  assert.match(entry, /export \* from '\.\/index\.js'/);
  assert.match(entry, /export \* as THREE from 'three'/);
  assert.match(entry, /createScreen/);
  assert.match(entry, /createHologram/);
  assert.match(read('src/bundle-core.js'), /export \* from '\.\/index\.js'/,
    '軽いScript版も同じ共有APIを含む');
});

test('script版の共通の部品は、npm版のimportと同じ名前で参照できる', () => {
  for (const file of ['src/bundle-modules.js', 'src/bundle.js']) {
    const source = read(file);
    const imports = new Map([...source.matchAll(/^import \* as (\w+) from '([^']+)';$/gm)].map(([, name, path]) => [name, path]));
    const entries = [...source.matchAll(/^ {2}'?((?:@?metaroom|three)[^':,]*)'?(?:: (\w+))?,?$/gm)];
    assert.ok(entries.length >= 4, file);
    for (const [, key, name = key] of entries) {
      const path = imports.get(name);
      const expected = path?.startsWith('.') ? `metaroom/${path.slice(2)}`.replace(/^metaroom\/index\.js$/, 'metaroom').replace(/^(metaroom\/plugins\/[\w-]+)\/index\.js$/, '$1') : path;
      assert.equal(key, expected, `${file} の ${name}`);
      imports.delete(name);
    }
    assert.deepEqual([...imports.keys()], [], `${file} で公開していないimport`);
  }
});

test('bundle build is a single minified IIFE named Metaroom', () => {
  const config = read('vite.bundle.config.js');
  assert.match(config, /name: 'Metaroom'/);
  assert.match(config, /formats: \['iife'\]/);
  assert.match(config, /metaroom\.min\.js/);
  // 見た目は JS に埋め込まず metaroom.min.css として別に出す
  assert.match(config, /cssFileName: 'metaroom\.min'/);
  assert.match(read('src/bundle.js'), /import '\.\/bundle\.css'/);
  const css = read('src/bundle.css');
  assert.match(css, /@import "\.\/ui\/style\.css"/);
  assert.match(css, /@import "\.\/ui\/side-dialog\.css"/);
  assert.match(css, /font-awesome/);
  // 既定プラグインのCSSは共通CSSに含める（軽い版のビルドが同じ
  // metaroom.min.css を上書きするので、JS側importだけだと消える）
  assert.match(css, /@import "\.\/plugins\/chat\/chat-bubbles\.css"/);
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts['bundle:build'], /vite\.bundle\.config\.js/);
  // 配信（sample:build）にも同じファイルが含まれる
  assert.match(pkg.scripts['sample:build'], /vite\.bundle\.config\.js --outDir dist-sample/);
  assert.match(pkg.scripts['bundle:build'], /vite\.default-avatars\.config\.js/);
  assert.match(pkg.scripts['sample:build'], /vite\.default-avatars\.config\.js --outDir dist-sample/);
});

test('script-tag example uses the published single file', () => {
  const html = read('examples/script-tag/index.html');
  assert.match(html, /<link rel="stylesheet" href="https:\/\/kmmz\.jp\/metaroom\/metaroom\.min\.css">/);
  assert.match(html, /<script src="https:\/\/kmmz\.jp\/metaroom\/metaroom\.min\.js"><\/script>/);
  assert.match(html, /Metaroom\.createMetaroom/);
  // アバターはVRMのURLを直接指定する（デフォルト一覧は別タグ案内のみ）
  assert.match(html, /url: 'https:\/\/kmmz\.jp\/metaroom\/avatars\/pixel\.vrm'/);
  assert.doesNotMatch(html, /defaultModels: Metaroom\.DEFAULT_AVATAR_MODELS/);
  // ファイルから直接開けるよう、プラグインは普通の <script> で読んで渡す
  assert.match(html, /<script src="cafe\.js"><\/script>/);
  assert.match(html, /plugins: \[pluginCafe\(\)\]/);
  assert.doesNotMatch(read('examples/script-tag/cafe.js'), /^\s*(import|export) /m);
});

test('avatar loading is part of the public entry (and so of the bundle)', () => {
  const index = read('src/index.js');
  assert.match(index, /createAvatarLoader/);
  assert.match(index, /createDefaultAvatars/);
  // デフォルトアバター一覧は本体入口に含めず、別入口だけに置く
  assert.doesNotMatch(index, /DEFAULT_AVATAR_MODELS/);
  assert.match(read('src/bundle-default-avatars.js'), /default-models\.js/);
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.exports['./default-avatars'], './src/avatar/default-models.js');
});

test('default avatar models point at stable URLs and match sample/avatars', () => {
  const settings = JSON.parse(read('sample/avatars/avatars.json'));
  assert.deepEqual(
    DEFAULT_AVATAR_MODELS.map(({ id }) => id),
    Object.keys(settings)
  );
  for (const model of DEFAULT_AVATAR_MODELS) {
    assert.equal(model.url, `https://kmmz.jp/metaroom/avatars/${model.id}.vrm`);
    assert.equal(model.name, settings[model.id].name);
    assert.equal(model.height, settings[model.id].height);
    assert.ok(
      existsSync(new URL(`../sample/avatars/${model.id}.vrm`, import.meta.url)),
      `${model.id}.vrm exists`
    );
  }
  // 置き場所の差し替え（末尾の / はあってもなくてもよい）
  assert.equal(
    defaultAvatarModels('https://example.com/avatars')[0].url,
    'https://example.com/avatars/pixel.vrm'
  );
  assert.equal(
    defaultAvatarModels('https://example.com/avatars/')[0].url,
    'https://example.com/avatars/pixel.vrm'
  );
});

test('default-avatars build is a separate tag and copies VRMs to avatars/', () => {
  const config = read('vite.default-avatars.config.js');
  assert.match(config, /name: 'MetaroomDefaultAvatars'/);
  assert.match(config, /metaroom-default-avatars\.min\.js/);
  assert.doesNotMatch(read('vite.bundle.config.js'), /copyDefaultAvatars/);
  assert.match(config, /sample\/avatars/);
  assert.match(config, /copyDefaultAvatars/);
  assert.match(config, /join\(outDir, 'avatars'\)/);
});

test('latest/ にはビルドの写しを、版番号のフォルダーには公開した配布物を置く', async () => {
  const { mkdtempSync, writeFileSync, existsSync, readFileSync: readFs } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createHash } = await import('node:crypto');
  const { addReleasedBundles, copyLatestBundle, BUNDLE_FILES } = await import('../scripts/copy-versioned-bundle.mjs');
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts['bundle:build'], /copy-versioned-bundle\.mjs dist-bundle/);
  assert.match(pkg.scripts['sample:build'], /copy-versioned-bundle\.mjs dist-sample/);
  assert.match(read('.github/workflows/sample-pages.yml'), /copy-versioned-bundle\.mjs dist-sample --released/);
  const dir = mkdtempSync(join(tmpdir(), 'metaroom-bundle-'));
  for (const file of BUNDLE_FILES) writeFileSync(join(dir, file), file);
  copyLatestBundle(dir);
  for (const file of BUNDLE_FILES) assert.equal(readFs(join(dir, 'latest', file), 'utf8'), file);
  // 公開していない版のフォルダーは作らない
  assert.equal(existsSync(join(dir, pkg.version)), false);

  const digest = (text) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
  const release = (tag, extra) => ({
    tag_name: tag,
    assets: BUNDLE_FILES.map((name) => ({ name, digest: digest(`${tag}/${name}`), browser_download_url: `https://files/${tag}/${name}` })),
    ...extra
  });
  const serve = (releases, body = (path) => path) => async (url) =>
    url.startsWith('https://api.') ? Response.json(releases) : new Response(body(url.replace('https://files/', '')));
  const releases = [release('v9.1.0'), release('v9.0.0'), release('v9.2.0', { draft: true }), release('v../evil'), release('other')];
  assert.deepEqual(await addReleasedBundles(dir, { request: serve(releases) }), ['9.1.0', '9.0.0']);
  for (const file of BUNDLE_FILES) assert.equal(readFs(join(dir, '9.0.0', file), 'utf8'), `v9.0.0/${file}`);
  assert.equal(readFs(join(dir, 'metaroom.min.js'), 'utf8'), 'metaroom.min.js');

  // 公開済みの版を配信から欠けさせない
  await assert.rejects(addReleasedBundles(dir, { request: serve(releases, () => '別の内容') }), /内容が一致しません/);
  await assert.rejects(addReleasedBundles(dir, { request: serve([release('v9.0.0', { assets: [] })]) }), /がありません/);
  await assert.rejects(addReleasedBundles(dir, { request: async () => new Response('', { status: 503 }), retryDelay: 0 }), /HTTP 503/);
  // 一時的な失敗はやり直し、見つからない場合はやり直さない
  let asked = 0;
  const flaky = serve(releases);
  const request = async (url) => {
    if (++asked === 1) throw new TypeError('fetch failed');
    return asked === 2 ? new Response('', { status: 502 }) : flaky(url);
  };
  assert.deepEqual(await addReleasedBundles(dir, { request, retryDelay: 0 }), ['9.1.0', '9.0.0']);
  asked = 0;
  await assert.rejects(addReleasedBundles(dir, { request: async () => { asked++; return new Response('', { status: 404 }); }, retryDelay: 0 }), /HTTP 404/);
  assert.equal(asked, 1);
});

test('core bundle is the light build without default plugins', async () => {
  const entry = read('src/bundle-core.js');
  assert.match(entry, /export \* from '\.\/index\.js'/);
  assert.match(entry, /export \* as THREE from 'three'/);
  assert.match(entry, /DEFAULT_PLUGIN_IDS = Object\.freeze\(\[\]\)/);
  // 既定プラグインの組は含めない（全部入り版との唯一の違い）
  assert.doesNotMatch(entry, /default-plugins\.js/);
  assert.doesNotMatch(entry, /plugins\/(chat|multiplayer|debug|emotes|gamepad|command)\//);
  const config = read('vite.bundle-core.config.js');
  assert.match(config, /name: 'Metaroom'/);
  assert.match(config, /metaroom-core\.min\.js/);
  assert.match(config, /cssFileName: 'metaroom\.min'/);
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts['bundle:build'], /vite\.bundle-core\.config\.js/);
  assert.match(pkg.scripts['sample:build'], /vite\.bundle-core\.config\.js --outDir dist-sample/);
  const { BUNDLE_FILES } = await import('../scripts/copy-versioned-bundle.mjs');
  assert.ok(BUNDLE_FILES.includes('metaroom-core.min.js'));
  const docs = read('docs/script-tag.md');
  assert.match(docs, /https:\/\/kmmz\.jp\/metaroom\/metaroom-core\.min\.js/);
  assert.match(docs, /latest\/metaroom-core\.min\.js/);
});

test('core bundle plugins option rejects default-plugin settings with a reason', async () => {
  const { normalizeCorePluginsOption } = await import('../src/plugin-url.js');
  assert.deepEqual(normalizeCorePluginsOption(['./a.js']), { load: ['./a.js'], exclude: [] });
  assert.deepEqual(normalizeCorePluginsOption({ exclude: ['chat'] }), {
    load: [],
    exclude: ['chat']
  });
  // 全部入り版から差し替えるだけなら書き換え不要
  assert.deepEqual(normalizeCorePluginsOption({ defaults: false }), { load: [], exclude: [] });
  assert.throws(
    () => normalizeCorePluginsOption({ defaults: true }),
    /metaroom-core\.min\.js は既定プラグインを持ちません/
  );
  assert.throws(
    () => normalizeCorePluginsOption({ options: { multiplayer: {} } }),
    /plugins\.options は全部入り版/
  );
});

test('built bundle css is checked for default-plugin styles after overwrite', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { checkBundleCss } = await import('../scripts/check-bundle-css.mjs');
  const pkg = JSON.parse(read('package.json'));
  // 全部入り→軽い版の順で同じ metaroom.min.css を上書きするので、
  // ビルドの最後に中身を確かめる
  assert.match(pkg.scripts['bundle:build'], /check-bundle-css\.mjs dist-bundle$/);
  assert.match(pkg.scripts['sample:build'], /check-bundle-css\.mjs dist-sample$/);

  const dir = mkdtempSync(join(tmpdir(), 'metaroom-css-'));
  const withChat = '.chat-overlay{position:fixed}.chat-overlay-form{display:none}';
  writeFileSync(join(dir, 'metaroom.min.css'), withChat);
  mkdirSync(join(dir, 'latest'));
  writeFileSync(join(dir, 'latest', 'metaroom.min.css'), withChat);
  assert.equal(checkBundleCss(dir), withChat.length);

  // chat分が上書きで消えたら理由付きで失敗する
  writeFileSync(join(dir, 'metaroom.min.css'), '.side-dialog{display:block}');
  writeFileSync(join(dir, 'latest', 'metaroom.min.css'), '.side-dialog{display:block}');
  assert.throws(() => checkBundleCss(dir), /chat-overlay/);

  // latest/ の写しだけ古い場合も失敗する
  writeFileSync(join(dir, 'metaroom.min.css'), withChat);
  assert.throws(() => checkBundleCss(dir), /食い違います/);
});
