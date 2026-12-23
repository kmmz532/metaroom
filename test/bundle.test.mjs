import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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
});

test('script-tag example uses the published single file', () => {
  const html = read('examples/script-tag/index.html');
  assert.match(html, /<link rel="stylesheet" href="https:\/\/kmmz\.jp\/metaroom\/metaroom\.min\.css">/);
  assert.match(html, /<script src="https:\/\/kmmz\.jp\/metaroom\/metaroom\.min\.js"><\/script>/);
  assert.match(html, /Metaroom\.createMetaroom/);
});
