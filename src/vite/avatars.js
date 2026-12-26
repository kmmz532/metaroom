// Vite のプラグイン。アプリの avatars/ に置いた VRM の一覧を、仮想モジュール virtual:metaroom-avatars
// （[{ id, name, height, url }]）として返す。createPlayer の avatar.defaultModels にそのまま渡せる。
//
//   import avatars from 'virtual:metaroom-avatars';
//   createPlayer(app, { avatar: { defaultModels: avatars } });
//
// id はファイル名（拡張子を除く）。avatars/avatars.json（省略可）で、表示名・身長・並び順を指定する
//   { "ファイル名": { "name": "表示名", "height": 1.5 } }
// avatars.json に書いた順に並べ、書いていない VRM はファイル名の順で後に続ける。先頭が初期のアバターになる
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { compactVrm } from './compact-vrm.js';

const ID = 'virtual:metaroom-avatars';
const RESOLVED = `\0${ID}`;
const SETTINGS = 'avatars.json';
// 標準アバターの選択で、別の意味に使う id（plugins/avatar-loader/loader.js）
const RESERVED = ['legacy', 'custom'];
const isModel = (file) => /\.vrm$/i.test(file);

function readSettings(file) {
  if (!existsSync(file)) return {};
  let settings;
  try {
    settings = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file} を読み込めません: ${error.message}`);
  }
  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!isObject(settings) || !Object.values(settings).every(isObject))
    throw new Error(`${file} は { "ファイル名": { "name", "height" } } の形で書いてください`);
  for (const [id, { name, height }] of Object.entries(settings)) {
    if (name !== undefined && typeof name !== 'string') throw new Error(`${file} の ${id} の name は文字列で書いてください`);
    if (height !== undefined && !(typeof height === 'number' && height > 0))
      throw new Error(`${file} の ${id} の height は正の数で書いてください`);
  }
  return settings;
}

// dir の直下の VRM を [{ id, name, height, file }] で返す。height は指定がなければ省く
export function listAvatars(dir) {
  if (!existsSync(dir)) return [];
  const files = new Map(
    readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && isModel(entry.name))
      .map((entry) => [entry.name.replace(/\.vrm$/i, ''), join(dir, entry.name)])
      .sort(([a], [b]) => (a < b ? -1 : 1))
  );
  for (const id of RESERVED)
    if (files.has(id)) throw new Error(`${files.get(id)} は使えないファイル名です。別の名前に変えてください`);
  const settings = readSettings(join(dir, SETTINGS));
  return [...new Set([...Object.keys(settings), ...files.keys()])]
    .filter((id) => files.has(id))
    .map((id) => {
      const { name = id, height } = settings[id] ?? {};
      return { id, name, ...(height === undefined ? {} : { height }), file: files.get(id) };
    });
}

// dir: VRM を置くフォルダー（既定 avatars）
// compact: ビルドした VRM の頂点の値の端数を丸め、転送量を減らす（compact-vrm.js。既定 false）
export function metaroomAvatars({ dir = 'avatars', compact = false } = {}) {
  let base = '';
  let building = false;
  return {
    name: 'metaroom-avatars',
    configResolved(config) {
      base = resolve(config.root, dir);
      building = config.command === 'build';
    },
    // 開発中に VRM や avatars.json を加える・消す・書き換えると、一覧を作り直す
    configureServer(server) {
      server.watcher.add(base);
      const refresh = (event, path) => {
        const file = resolve(path);
        if (dirname(file) !== base) return;
        // VRM の中身だけが変わったときは、一覧は変わらない
        if (basename(file) !== SETTINGS && (event === 'change' || !isModel(file))) return;
        const module = server.moduleGraph.getModuleById(RESOLVED);
        if (!module) return;
        server.moduleGraph.invalidateModule(module);
        server.ws.send({ type: 'full-reload' });
      };
      for (const event of ['add', 'unlink', 'change']) server.watcher.on(event, (path) => refresh(event, path));
    },
    resolveId: (id) => (id === ID ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) return null;
      const avatars = listAvatars(base);
      if (compact && building) {
        const items = avatars.map(({ file, ...avatar }) => {
          this.addWatchFile(file);
          const ref = this.emitFile({ type: 'asset', name: basename(file), source: compactVrm(readFileSync(file)) });
          return `  { ...${JSON.stringify(avatar)}, url: import.meta.ROLLUP_FILE_URL_${ref} }`;
        });
        return `export default [\n${items.join(',\n')}\n];\n`;
      }
      const imports = avatars.map(
        ({ file }, i) => `import a${i} from ${JSON.stringify(`${file.replace(/\\/g, '/')}?url`)};`
      );
      const items = avatars.map(({ file: _, ...avatar }, i) => `  { ...${JSON.stringify(avatar)}, url: a${i} }`);
      return `${imports.join('\n')}\nexport default [\n${items.join(',\n')}\n];\n`;
    }
  };
}
