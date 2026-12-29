// script タグ版の配信ファイルを、latest/ と <版番号>/ に置く。
//   node scripts/copy-versioned-bundle.mjs dist-sample             latest/ にビルドの写しを置く
//   node scripts/copy-versioned-bundle.mjs dist-sample --released  <版番号>/ に、GitHub Releaseで公開した配布物を置く
// 素材をまとめる道具（src/tools/）はルートに置く。
// ルートと latest/ は常に最新とする。<版番号>/ は公開時の配布物をそのまま配信し、後から変えない。
// 公開していない版のフォルダーは作らない。
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY = 'kmmz532/metaroom';
export const BUNDLE_FILES = [
  'metaroom.min.js',
  'metaroom-core.min.js',
  'metaroom.min.css',
  'metaroom-default-avatars.min.js'
];

export function copyLatestBundle(outDir) {
  mkdirSync(join(outDir, 'latest'), { recursive: true });
  for (const file of BUNDLE_FILES) copyFileSync(join(outDir, file), join(outDir, 'latest', file));
  for (const file of ['embed-assets.mjs', 'embed.html'])
    copyFileSync(fileURLToPath(new URL(`../src/tools/${file}`, import.meta.url)), join(outDir, file));
}

// 1つでも取得できなければ失敗させる（公開済みの版が配信から消えるのを防ぐ）
export async function addReleasedBundles(outDir, { request = fetch, token = process.env.GH_TOKEN, retryDelay = 2000 } = {}) {
  // 通信の切断と、相手側の一時的な失敗（429・5xx）は、間を空けて3回までやり直す
  const get = async (url, headers) => {
    for (let left = 3; ; left--) {
      let failure;
      try {
        const response = await request(url, { headers });
        if (response.ok) return Buffer.from(await response.arrayBuffer());
        failure = new Error(`copy-versioned-bundle: ${url} を取得できません（HTTP ${response.status}）`);
        if (response.status !== 429 && response.status < 500) left = 0;
      } catch (error) {
        failure = new Error(`copy-versioned-bundle: ${url} の取得中に通信が切れました`, { cause: error });
      }
      if (left <= 0) throw failure;
      await new Promise((done) => setTimeout(done, retryDelay * (4 - left)));
    }
  };
  const releases = [];
  for (let page = 1; ; page++) {
    const list = JSON.parse(await get(`https://api.github.com/repos/${REPOSITORY}/releases?per_page=100&page=${page}`,
      token ? { authorization: `Bearer ${token}` } : {}));
    releases.push(...list);
    if (list.length < 100) break;
  }
  const versions = [];
  for (const { tag_name: tag, draft, assets } of releases) {
    const version = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];
    if (!version || draft) continue;
    const files = await Promise.all(BUNDLE_FILES.map(async (file) => {
      const asset = assets.find(({ name }) => name === file);
      if (!asset) throw new Error(`copy-versioned-bundle: ${tag} に ${file} がありません`);
      const data = await get(asset.browser_download_url);
      if (asset.digest && asset.digest !== `sha256:${createHash('sha256').update(data).digest('hex')}`)
        throw new Error(`copy-versioned-bundle: ${tag} の ${file} の内容が一致しません`);
      return [file, data];
    }));
    mkdirSync(join(outDir, version), { recursive: true });
    for (const [file, data] of files) writeFileSync(join(outDir, version, file), data);
    versions.push(version);
  }
  return versions;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outDir = process.argv[2] ?? 'dist-bundle';
  if (process.argv.includes('--released')) console.log(`公開済みの版: ${(await addReleasedBundles(outDir)).join('、') || 'なし'}`);
  else copyLatestBundle(outDir);
}
