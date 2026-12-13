// Vite のプラグイン。アプリのプラグイン（plugins/<名前>/index.js）の一覧を、読み込む順に並べた
// 仮想モジュール virtual:metaroom-plugins（[{ name, module }]）として返す。
// 開発でも本番でも、実行時にファイルを探したり依存を調べたりせず、ビルド時に決めた順で loadPlugins が読み込む。
//
//   import plugins from 'virtual:metaroom-plugins';
//   loadPlugins(host, plugins, { config, addLang });
//
// 順番は、各 index.js の id・requires・optional（文字列の配列で書く）から決める。
// config/<名前>.json に "enabled": false と書いたプラグインは、一覧に含めない（読み込まれない）
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ID = 'virtual:metaroom-plugins';
const RESOLVED = `\0${ID}`;

// index.js の中身から、プラグインの id・requires・optional を読む（書いていなければ省く）
export function readPluginInfo(source) {
  const list = (key) => {
    const match = source.match(new RegExp(`\\b${key}:\\s*\\[([^\\]]*)\\]`));
    return match ? [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]) : [];
  };
  const id = source.match(/\bid:\s*['"]([^'"]+)['"]/)?.[1];
  return { id, requires: list('requires'), optional: list('optional') };
}

// [{ name, id, requires, optional }] を、依存するプラグインが先になる順に並べる。循環していれば例外とする
export function orderPlugins(list) {
  const byId = new Map(list.map((item) => [item.id ?? item.name, item]));
  const order = [];
  const state = new Map();
  const visit = (id, path) => {
    const item = byId.get(id);
    if (!item || state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') throw new Error(`プラグインの依存が循環しています: ${[...path, id].join(' → ')}`);
    state.set(id, 'visiting');
    for (const other of [...item.requires, ...item.optional]) visit(other, [...path, id]);
    state.set(id, 'done');
    order.push(item);
  };
  for (const id of byId.keys()) visit(id, []);
  return order;
}

// dir: アプリのプラグインのフォルダー（既定 plugins）/ configDir: 設定のフォルダー（既定 config）
// exclude: 一覧に含めないプラグインの名前（部屋の側で host.use するものなど）
export function metaroomPlugins({ dir = 'plugins', configDir = 'config', exclude = [] } = {}) {
  let root = '';
  const enabled = (name) => {
    const file = resolve(root, configDir, `${name}.json`);
    if (!existsSync(file)) return true;
    return JSON.parse(readFileSync(file, 'utf8')).enabled !== false;
  };
  return {
    name: 'metaroom-plugins',
    configResolved(config) {
      root = config.root;
    },
    resolveId: (id) => (id === ID ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) return null;
      const base = resolve(root, dir);
      const found = existsSync(base)
        ? readdirSync(base, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && existsSync(join(base, entry.name, 'index.js')))
            .map((entry) => {
              const file = join(base, entry.name, 'index.js');
              this.addWatchFile(file);
              const source = readFileSync(file, 'utf8');
              // プラグインを返す関数を default で export しているものだけを扱う
              if (!/export\s+default\s+function/.test(source)) return null;
              return { name: entry.name, file, ...readPluginInfo(source) };
            })
            .filter((item) => item && !exclude.includes(item.name) && enabled(item.name))
        : [];
      const order = orderPlugins(found);
      const imports = order.map(({ file }, i) => `import * as p${i} from ${JSON.stringify(file.replace(/\\/g, '/'))};`);
      const items = order.map(({ name }, i) => `{ name: ${JSON.stringify(name)}, module: p${i} }`);
      return `${imports.join('\n')}\nexport default [${items.join(', ')}];\n`;
    }
  };
}
