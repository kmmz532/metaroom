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
  assert.match(html, /metaroom-default-avatars\.min\.js/);
  assert.doesNotMatch(html, /defaultModels: Metaroom\.DEFAULT_AVATAR_MODELS/);
  assert.match(html, /Metaroom\.installAvatarBar\(app, player\)/);
  // プラグインはURLで指定する例（同梱の plugin.js）
  assert.match(html, /plugins: \['\.\/plugin\.js'\]/);
  assert.match(read('examples/script-tag/plugin.js'), /export default function helloPlugin/);
});

test('avatar loading is part of the public entry (and so of the bundle)', () => {
  const index = read('src/index.js');
  assert.match(index, /createAvatarLoader/);
  assert.match(index, /createDefaultAvatars/);
  assert.match(index, /installAvatarBar/);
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

test('versioned bundle URLs copy js/css/default-avatars to latest and version dirs', async () => {
  const { mkdtempSync, writeFileSync, readFileSync: readFs } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { copyVersionedBundle, BUNDLE_FILES } = await import(
    '../scripts/copy-versioned-bundle.mjs'
  );
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts['bundle:build'], /copy-versioned-bundle\.mjs dist-bundle/);
  assert.match(pkg.scripts['sample:build'], /copy-versioned-bundle\.mjs dist-sample/);
  const dir = mkdtempSync(join(tmpdir(), 'metaroom-bundle-'));
  for (const file of BUNDLE_FILES) writeFileSync(join(dir, file), file);
  const copied = copyVersionedBundle(dir, pkg.version);
  assert.equal(copied.length, BUNDLE_FILES.length * 2);
  for (const sub of ['latest', pkg.version])
    for (const file of BUNDLE_FILES)
      assert.equal(readFs(join(dir, sub, file), 'utf8'), file);
  // ルートのファイルはそのまま残る
  for (const file of BUNDLE_FILES)
    assert.equal(readFs(join(dir, file), 'utf8'), file);
  assert.throws(() => copyVersionedBundle(dir, '../evil'), /invalid version/);
});
