// package.json の exports（公開する入口の正本）を、リポジトリ内のファイルに対応付ける。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
export const publicExports = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).exports;

// 'metaroom/…' の参照先（例: './src/util.js'）。公開していなければ null
export function publicTarget(specifier) {
  const key = specifier.replace(/^metaroom(?=\/|$)/, '.');
  if (Object.hasOwn(publicExports, key)) return publicExports[key];
  const plugin = /^\.\/plugins\/([^/]+)$/.exec(key);
  return plugin ? publicExports['./plugins/*'].replace('*', plugin[1]) : null;
}

// Vite の resolve.alias。公開していないファイルは解決しないため、読み込むとビルドが失敗する
export const publicAliases = () => Object.entries(publicExports).map(([key, target]) => {
  const name = `metaroom${key.slice(1)}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\*', '([^/]+)');
  return { find: new RegExp(`^${name}$`), replacement: fileURLToPath(new URL(target.replace('*', '__PLUGIN__'), root)).replaceAll('\\', '/').replace('__PLUGIN__', '$1') };
});
