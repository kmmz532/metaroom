// script タグ版の配信ファイルを、ルートに加えて latest/ と
// <package.json の version>/ にも置く。ルートと latest/ は常に最新、
// 版番号フォルダはその版に固定したい利用者向け。
//   node scripts/copy-versioned-bundle.mjs dist-sample
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BUNDLE_FILES = [
  'metaroom.min.js',
  'metaroom-core.min.js',
  'metaroom.min.css',
  'metaroom-default-avatars.min.js'
];

export function copyVersionedBundle(outDir, version) {
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version))
    throw new Error(`copy-versioned-bundle: invalid version ${version}`);
  const copied = [];
  for (const dir of ['latest', version]) {
    const dest = join(outDir, dir);
    mkdirSync(dest, { recursive: true });
    for (const file of BUNDLE_FILES) {
      const src = join(outDir, file);
      if (!existsSync(src)) continue;
      copyFileSync(src, join(dest, file));
      copied.push(join(dir, file));
    }
  }
  return copied;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outDir = process.argv[2] ?? 'dist-bundle';
  const pkg = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8')
  );
  const copied = copyVersionedBundle(outDir, pkg.version);
  console.log(`versioned bundle (${pkg.version}): ${copied.join(', ')}`);
}
