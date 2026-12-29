// script タグ版の metaroom.min.css に、既定プラグイン（chat）の
// スタイルが入っているかビルド後に確かめる。
// 全部入り版と軽い版は同じ metaroom.min.css を出すので、後から
// ビルドする側が上書きしても中身が欠けないことをここで保証する。
// latest/ の写しがルートと食い違う場合も失敗にする。
//   node scripts/check-bundle-css.mjs dist-sample
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 既定プラグインのうち、共通CSS（src/bundle.css）に含める分の目印
export const REQUIRED_CSS_MARKERS = ['.chat-overlay{', '.chat-overlay-form{'];

export function checkBundleCss(outDir) {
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
  const latest = join(outDir, 'latest', 'metaroom.min.css');
  if (existsSync(latest) && readFileSync(latest, 'utf8') !== css)
    throw new Error('check-bundle-css: latest/metaroom.min.css がルートと食い違います');
  // Three.js や本体が2つずつ入ると、クラスの判定が食い違い、物を置けない。Windows でドライブ名の大文字と小文字が混ざると起きる
  const script = join(outDir, 'metaroom.min.js');
  if (existsSync(script) && readFileSync(script, 'utf8').split('THREE.WebGLRenderer: Context Lost').length > 2)
    throw new Error('check-bundle-css: metaroom.min.js に同じモジュールが2つ入っています。PowerShell から、ドライブ名をそろえてビルドしてください');
  return css.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outDir = process.argv[2] ?? 'dist-bundle';
  const size = checkBundleCss(outDir);
  console.log(`bundle css ok: metaroom.min.css ${size} bytes (chat含む)`);
}
