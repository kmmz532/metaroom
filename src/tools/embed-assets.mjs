// モデル・画像・音声を、1つのJavaScriptファイルにまとめる。index.html を直接開いたページ（file://）でも素材を読み込めるようにする。
//   node embed-assets.mjs <素材のフォルダー> [出力するファイル（既定 assets.js）]
// 素材の名前は、フォルダーからの相対パスから拡張子を除いたもの（assets/train.glb → 'train'、assets/sounds/bell.mp3 → 'sounds/bell'）。
// ページでは assets.js を読み込み、createMetaroom({ assets: MetaroomAssets }) に渡す。
// 同じ処理を、ブラウザーのページ（embed.html）からも使う。Node.js の機能は、下の main だけで使う。
const TYPES = {
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4'
};
// 名前を見れば、素材ではないと分かる物。知らせずに除く
const NOTES = /(^|\/)(\.[^/]*|[^/]*\.(txt|md|html|url|pdf))$/i;
// 読み込みに追加の部品が必要な圧縮
const PACKED = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'];

const extensionOf = (path) => /\.([^./]+)$/.exec(path)?.[1].toLowerCase() ?? '';

function base64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
const dataUrl = (path, bytes) => `data:${TYPES[extensionOf(path)]};base64,${base64(bytes)}`;

function resolvePath(from, uri) {
  const parts = from.split('/').slice(0, -1);
  for (const part of decodeURIComponent(uri).split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  return parts.join('/');
}

function gltfOf(path, bytes) {
  if (extensionOf(path) === 'gltf') return JSON.parse(new TextDecoder().decode(bytes));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20 || view.getUint32(0, true) !== 0x46546c67) throw new Error(`${path} は .glb の形式ではありません`);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))));
}

// files: Map<相対パス, Uint8Array>。{ script, assets: [{ name, path, size }], warnings } を返す
export function embedAssets(files) {
  const warnings = [];
  const used = new Set(); // .gltf が参照する .bin と画像。単独の素材にはしない
  const urls = new Map();
  for (const [path, bytes] of files) {
    const extension = extensionOf(path);
    if (extension !== 'gltf' && extension !== 'glb') continue;
    const gltf = gltfOf(path, bytes);
    const packed = PACKED.filter((name) => gltf.extensionsRequired?.includes(name));
    if (packed.length) warnings.push(`${path} は圧縮（${packed.join('・')}）されており、読み込めません。圧縮のないモデルを使用してください`);
    const parts = [...(gltf.buffers ?? []), ...(gltf.images ?? [])].filter(({ uri }) => uri && !uri.startsWith('data:'));
    if (!parts.length) continue;
    if (extension === 'glb') {
      warnings.push(`${path} は別のファイル（${parts.map(({ uri }) => uri).join('・')}）を参照しており、その部分は表示されません。1つにまとまった .glb か、.gltf を使用してください`);
      continue;
    }
    for (const part of parts) {
      const target = resolvePath(path, part.uri);
      const found = files.get(target);
      if (!found || !TYPES[extensionOf(target)]) throw new Error(`${path} が参照する ${part.uri} がありません。同じフォルダーの構成のまま置いてください`);
      used.add(target);
      part.uri = dataUrl(target, found);
    }
    urls.set(path, dataUrl(path, new TextEncoder().encode(JSON.stringify(gltf))));
  }
  const names = new Map();
  for (const [path, bytes] of files) {
    if (used.has(path) || NOTES.test(path)) continue;
    const extension = extensionOf(path);
    if (!TYPES[extension] || extension === 'bin') {
      warnings.push(`${path} は対応していない形式のため、含めません（対応する形式：${Object.keys(TYPES).filter((type) => type !== 'bin').join('・')}）`);
      continue;
    }
    const name = path.slice(0, -extension.length - 1);
    const other = names.get(name);
    if (other) throw new Error(`${other.path} と ${path} は同じ名前（${name}）になります。どちらかの名前を変えてください`);
    names.set(name, { name, path, url: urls.get(path) ?? dataUrl(path, bytes) });
  }
  const assets = [...names.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
  if (!assets.length) throw new Error('素材がありません');
  const lines = assets.map(({ name, url }) => `  ${JSON.stringify(name)}: ${JSON.stringify(url)}`);
  return {
    script: `// embed-assets.mjs が作成したファイル。素材を変えた場合は作り直す\nglobalThis.MetaroomAssets = { ...globalThis.MetaroomAssets,\n${lines.join(',\n')}\n};\n`,
    assets: assets.map(({ name, path, url }) => ({ name, path, size: url.length })),
    warnings
  };
}

async function main(folder, output = 'assets.js') {
  const { readdirSync, readFileSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  if (!folder) throw new Error('使用方法: node embed-assets.mjs <素材のフォルダー> [出力するファイル]');
  const files = new Map(readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath ?? entry.path, entry.name))
    .map((path) => [path.slice(join(folder, '/').length).replaceAll('\\', '/'), readFileSync(path)]));
  const { script, assets, warnings } = embedAssets(files);
  writeFileSync(output, script);
  const mb = (size) => `${(size / 1e6).toFixed(2)} MB`;
  for (const { name, path, size } of assets) console.log(`'${name}'  ${path}  ${mb(size)}`);
  for (const warning of warnings) console.warn(`注意: ${warning}`);
  console.log(`${output} を作成しました（${assets.length}件、${mb(script.length)}）`);
}

if (globalThis.process?.argv?.[1]) {
  const { realpathSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  if (realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)))
    await main(...process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
