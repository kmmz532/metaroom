// Vite のプラグイン。素材の一覧を、仮想モジュール virtual:metaroom-assets（{ 名前: URL }）として返す。
// 素材はプラグインのフォルダーの assets/ に置き、名前は「プラグインの ID/ファイル名（拡張子を除く）」とする。
// 同じ名前は、後に読むものを使用する（metaroom のプラグイン → アプリのプラグイン・部屋 → アプリの assets/）
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ID = 'virtual:metaroom-assets';
const RESOLVED = `\0${ID}`;
const CORE_PLUGINS = fileURLToPath(new URL('../plugins/', import.meta.url));

// dir の中のファイルを [名前, ファイル] で返す。名前は prefix と、dir からのパス（拡張子を除く）
function scan(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => {
      const file = join(entry.parentPath ?? entry.path, entry.name);
      const path = file.slice(dir.length).replace(/\\/g, '/').replace(/^\//, '');
      return [prefix + path.replace(/\.[^./]+$/, ''), file];
    });
}
// parent の下の各フォルダー（プラグイン・部屋）の assets/ を集める
const scanPlugins = (parent) =>
  existsSync(parent)
    ? readdirSync(parent, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .flatMap((entry) => scan(join(parent, entry.name, 'assets'), `${entry.name}/`))
    : [];

// pluginDirs: アプリのプラグインと部屋のフォルダー（既定は plugins・rooms）/ dir: 上書き用の素材のフォルダー（既定 assets）
export function metaroomAssets({ pluginDirs = ['plugins', 'rooms'], dir = 'assets' } = {}) {
  let root = '';
  return {
    name: 'metaroom-assets',
    configResolved(config) {
      root = config.root;
    },
    resolveId: (id) => (id === ID ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) return null;
      const files = new Map([
        ...scanPlugins(CORE_PLUGINS),
        ...pluginDirs.flatMap((name) => scanPlugins(resolve(root, name))),
        ...scan(resolve(root, dir))
      ]);
      const entries = [...files];
      const imports = entries.map(
        ([, file], i) => `import a${i} from ${JSON.stringify(`${file.replace(/\\/g, '/')}?url`)};`
      );
      const map = entries.map(([name], i) => `  ${JSON.stringify(name)}: a${i}`).join(',\n');
      return `${imports.join('\n')}\nexport default {\n${map}\n};\n`;
    }
  };
}
