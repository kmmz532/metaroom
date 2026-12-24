// script タグ版の metaroom.min.css に、既定プラグイン（chat）の
// スタイルが入っているかビルド後に確かめる。
// 全部入り版と軽い版は同じ metaroom.min.css を出すので、後から
// ビルドする側が上書きしても中身が欠けないことをここで保証する。
// latest/ と <version>/ の写しがルートと食い違う場合も失敗にする。
//   node scripts/check-bundle-css.mjs dist-sample
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 既定プラグインのうち、共通CSS（src/bundle.css）に含める分の目印
export const REQUIRED_CSS_MARKERS = ['.chat-overlay{', '.chat-overlay-form{'];

export function checkBundleCss(outDir, version) {
  const rootPath = join(outDir, 'metaroom.min.css');
  if (!existsSync(rootPath))
    throw new Error(`check-bundle-css: ${rootPath} がありません`);
  const css = readFileSync(rootPath, 'utf8');
  for (const marker of REQUIRED_CSS_MARKERS)
    if (!css.includes(marker))
      throw new Error(
        `check-bundle-css: metaroom.min.css に ${marker} がありません` +
          '（既定プラグインのCSSが上書きで消えています）'
      );
  for (const dir of ['latest', version]) {
    if (!dir) continue;
    const copyPath = join(outDir, dir, 'metaroom.min.css');
    if (!existsSync(copyPath)) continue;
    if (readFileSync(copyPath, 'utf8') !== css)
      throw new Error(
        `check-bundle-css: ${dir}/metaroom.min.css がルートと食い違います`
      );
  }
  return css.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outDir = process.argv[2] ?? 'dist-bundle';
  const pkg = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8')
  );
  const size = checkBundleCss(outDir, pkg.version);
  console.log(`bundle css ok: metaroom.min.css ${size} bytes (chat含む)`);
}
