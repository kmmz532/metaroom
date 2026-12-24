import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const mdFiles = [];
const walk = (dir) => {
  for (const name of readdirSync(join(root, dir))) {
    if (name === '.git' || name === 'node_modules') continue;
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) walk(path);
    else if (name.endsWith('.md')) mdFiles.push(path);
  }
};
walk('.');

test('docs の相対リンク先が存在する', () => {
  const broken = [];
  for (const file of mdFiles) {
    const text = readFileSync(join(root, file), 'utf8');
    for (const [, target] of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const url = target.trim().replace(/^<|>$/g, '').split(/\s/)[0];
      if (/^[a-z]+:|^#/.test(url)) continue;
      const path = decodeURIComponent(url.split('#')[0]);
      if (path && !existsSync(normalize(join(root, dirname(file), path)))) broken.push(`${file} -> ${url}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('package.json の exports 先が存在する', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const missing = [];
  for (const [name, value] of Object.entries(pkg.exports ?? {})) {
    for (const target of typeof value === 'object' ? Object.values(value) : [value]) {
      if (typeof target === 'string' && !target.includes('*') && !existsSync(join(root, target)))
        missing.push(`${name} -> ${target}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('標準プラグインは plugin-api.md に載っている', () => {
  const api = readFileSync(join(root, 'docs/plugin-api.md'), 'utf8');
  const undocumented = readdirSync(join(root, 'src/plugins'))
    .filter((name) => statSync(join(root, 'src/plugins', name)).isDirectory() && !api.includes(name));
  assert.deepEqual(undocumented, []);
});
