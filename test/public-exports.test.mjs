// 公開する入口（package.json の exports）と、src/ の依存の向きを固定する
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, posix } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { publicExports, publicTarget } from '../scripts/public-exports.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(root + path, 'utf8');
const files = execFileSync('git', ['ls-files', '-z', '--recurse-submodules', 'src', 'sample', 'examples', 'experiments', 'extrapack', 'docs'], { cwd: root, encoding: 'utf8' })
  .split('\0').filter((path) => path && existsSync(root + path));
const imports = (source) => [...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)].map(([, spec]) => spec);
const isPublic = (spec) => {
  const target = publicTarget(spec);
  return Boolean(target && existsSync(root + target));
};

test('公開する入口は1つずつ記載し、src/ 全体を公開しない', () => {
  assert.deepEqual(Object.keys(publicExports).filter((key) => key.includes('*')), ['./plugins/*']);
  assert.equal(publicTarget('metaroom/app.js'), null);
  assert.equal(publicTarget('metaroom/plugins/screen/clip-path.js'), null);
});

test('sample・examples・experiments・extrapack・文書は、公開した入口だけを使用する', () => {
  const internal = [];
  for (const file of files.filter((path) => /^(sample|examples|experiments|extrapack|docs)\/.*\.(m?js|md)$/.test(path)))
    for (const spec of imports(read(file)))
      if (/^metaroom(\/|$)/.test(spec) && !isPublic(spec)) internal.push(`${file} -> ${spec}`);
  assert.deepEqual(internal, []);
});

test('script版の modules は、公開した入口だけを持つ', () => {
  const ids = ['src/bundle-modules.js', 'src/bundle.js'].flatMap((file) => [...read(file).matchAll(/^ {2}'(metaroom\/[^']+)':/gm)].map(([, id]) => id));
  assert.ok(ids.length > 20);
  assert.deepEqual(ids.filter((id) => !isPublic(id)), []);
});

test('本体はプラグインをimportせず、プラグイン同士は循環しない', () => {
  const entries = new Set(['src/index.js', 'src/bundle.js', 'src/bundle-core.js', 'src/bundle-modules.js']);
  const plugin = (path) => /^src\/plugins\/([^/]+)\//.exec(path)?.[1];
  const reversed = [];
  const uses = new Map();
  for (const file of files.filter((path) => /^src\/.*\.js$/.test(path) && !entries.has(path)))
    for (const spec of imports(read(file))) {
      if (!spec.startsWith('.')) continue;
      const to = plugin(posix.join(dirname(file), spec));
      const from = plugin(file);
      if (!to || to === from) continue;
      if (!from) reversed.push(`${file} -> ${spec}`);
      else uses.set(from, (uses.get(from) ?? new Set()).add(to));
    }
  assert.deepEqual(reversed, []);
  const visit = (id, path) => {
    assert.ok(!path.includes(id), `プラグインの循環: ${[...path, id].join(' -> ')}`);
    for (const next of uses.get(id) ?? []) visit(next, [...path, id]);
  };
  for (const id of uses.keys()) visit(id, []);
});
