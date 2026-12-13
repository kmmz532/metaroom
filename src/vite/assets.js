// Vite のプラグイン。metaroom の assets/ と、アプリの assets/ にある素材の一覧を、
// 仮想モジュール virtual:metaroom-assets（{ 名前: URL }）として返す。同じ名前はアプリの側を使う
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ID = 'virtual:metaroom-assets';
const RESOLVED = `\0${ID}`;
const CORE = fileURLToPath(new URL('../../assets/', import.meta.url));

function scan(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => {
      const file = join(entry.parentPath ?? entry.path, entry.name);
      const name = file
        .slice(dir.length)
        .replace(/\\/g, '/')
        .replace(/^\//, '')
        .replace(/\.[^./]+$/, '');
      return [name, file];
    });
}

// dir: アプリの素材の置き場所（既定は Vite の root の assets/）
export function metaroomAssets({ dir } = {}) {
  let appDir = '';
  return {
    name: 'metaroom-assets',
    configResolved(config) {
      appDir = resolve(dir ?? join(config.root, 'assets'));
    },
    resolveId: (id) => (id === ID ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) return null;
      const files = new Map([...scan(resolve(CORE)), ...scan(appDir)]);
      const entries = [...files];
      const imports = entries.map(
        ([, file], i) => `import a${i} from ${JSON.stringify(`${file.replace(/\\/g, '/')}?url`)};`
      );
      const map = entries.map(([name], i) => `  ${JSON.stringify(name)}: a${i}`).join(',\n');
      return `${imports.join('\n')}\nexport default {\n${map}\n};\n`;
    }
  };
}
