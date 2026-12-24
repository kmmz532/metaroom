// V2-02 catalog measurement. Reproducible counts for docs/v2/catalog.md.
// Usage: node scripts/v2-catalog.mjs [--json]
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isKnownHook, KNOWN_HOOKS } from '../src/hook-names.js';

const AREAS = ['src', 'src/plugins', 'src/world', 'sample', 'sample/rooms', 'sample/plugins'];
const CODE = /\.(?:js|mjs)$/;

function codeFiles(root, area) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (CODE.test(entry.name)) out.push(path);
    }
  };
  walk(join(root, area));
  return out.sort();
}

export function collectCatalog(root = '.') {
  const areas = AREAS.map((area) => {
    const files = codeFiles(root, area);
    const lines = files.reduce(
      (sum, file) => sum + readFileSync(file, 'utf8').split('\n').length - 1,
      0,
    );
    return { area, files: files.length, lines };
  });

  const sources = [...codeFiles(root, 'src'), ...codeFiles(root, 'sample')].map((file) => ({
    file: relative(root, file),
    text: readFileSync(file, 'utf8'),
  }));

  const hookUse = new Map();
  const hookPattern =
    /hooks\??\.(?:on|emit|filter|guard|check|applyFilters)\(\s*['"]([^'"]+)['"]/g;
  for (const { text } of sources) {
    for (const match of text.matchAll(hookPattern)) {
      hookUse.set(match[1], (hookUse.get(match[1]) ?? 0) + 1);
    }
  }
  const hooks = [...hookUse.entries()]
    .map(([name, uses]) => ({ name, uses, known: isKnownHook(name) }))
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));

  const shared = { value: 0, define: 0, defineFiles: [] };
  for (const { file, text } of sources) {
    shared.value += [...text.matchAll(/\.shared\.value\(/g)].length;
    const defines = [...text.matchAll(/\.shared\.define\(/g)].length;
    if (defines) {
      shared.define += defines;
      shared.defineFiles.push(file);
    }
  }

  const largest = sources
    .map(({ file, text }) => ({ file, lines: text.split('\n').length - 1 }))
    .sort((a, b) => b.lines - a.lines)
    .slice(0, 10);

  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  return {
    areas,
    hooks,
    knownHooks: KNOWN_HOOKS.size,
    shared,
    largest,
    exports: Object.keys(pkg.exports ?? {}),
  };
}

export function catalogMarkdown(catalog) {
  const lines = ['## 規模（JS/MJSのみ）', '', '| 場所 | ファイル | 行数 |', '| --- | ---: | ---: |'];
  for (const { area, files, lines: count } of catalog.areas) {
    lines.push(`| ${area} | ${files} | ${count.toLocaleString('en-US')} |`);
  }
  lines.push(
    '',
    `## Hook一覧（使用${catalog.hooks.length}種、登録済み${catalog.knownHooks}種）`,
    '',
    '使用数は src+sample の hooks.on/emit/filter/guard/check/applyFilters 出現数。',
    '',
    '| Hook | 使用数 |',
    '| --- | ---: |',
  );
  for (const { name, uses } of catalog.hooks) lines.push(`| ${name} | ${uses} |`);
  lines.push(
    '',
    '## 共有State',
    '',
    `- 宣言形 \`shared.value\` 呼び出し: ${catalog.shared.value}件`,
    `- 手書き \`shared.define\` 呼び出し: ${catalog.shared.define}件（${catalog.shared.defineFiles.join(', ') || 'なし'}）`,
    '',
    '## 大きいファイル（上位10）',
    '',
    '| ファイル | 行数 |',
    '| --- | ---: |',
  );
  for (const { file, lines: count } of catalog.largest) {
    lines.push(`| ${file} | ${count.toLocaleString('en-US')} |`);
  }
  lines.push('', '## package exports', '');
  for (const name of catalog.exports) lines.push(`- \`${name}\``);
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const catalog = collectCatalog('.');
  console.log(process.argv.includes('--json') ? JSON.stringify(catalog, null, 2) : catalogMarkdown(catalog));
}
