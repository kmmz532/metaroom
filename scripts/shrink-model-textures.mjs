// モデル（.glb）に入っている画像を縮め、GPU のメモリと転送量を減らす。形と材質は変えない。
//   node scripts/shrink-model-textures.mjs <model.glb> [出力.glb] [--size 512]
// 全体が1色の画像は 4×4 にする。それ以外は、長い辺が size を超えるときだけ縮める。
// 1024×1024 の画像は、ファイルが小さくても GPU では1枚 5.3 MB になる。
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import sharp from 'sharp';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { size: { type: 'string', default: '512' } } });
const [input, output = input] = positionals;
const limit = Number(values.size);
if (!input || !(limit > 0)) throw new Error('使い方: node scripts/shrink-model-textures.mjs <model.glb> [出力.glb] [--size 512]');

const FLAT = 2; // 1色とみなす、色の差の上限
const source = readFileSync(input);
if (source.toString('latin1', 0, 4) !== 'glTF') throw new Error(`${input}: .glb ではありません`);
const jsonLength = source.readUInt32LE(12);
const json = JSON.parse(source.toString('utf8', 20, 20 + jsonLength));
const binary = source.subarray(20 + jsonLength + 8);
const chunks = json.bufferViews.map(({ byteOffset = 0, byteLength }) => binary.subarray(byteOffset, byteOffset + byteLength));

const memory = (width, height) => (width * height * 4 * 4) / 3 / 1048576;
let [before, after] = [0, 0];
for (const [index, image] of (json.images ?? []).entries()) {
  if (image.bufferView === undefined) continue;
  const data = chunks[image.bufferView];
  const { width, height } = await sharp(data).metadata();
  const { channels } = await sharp(data).stats();
  const flat = channels.every(({ min, max }) => max - min <= FLAT);
  const scale = flat ? 4 / Math.max(width, height) : Math.min(1, limit / Math.max(width, height));
  const [w, h] = [width, height].map((n) => Math.max(1, Math.round(n * scale)));
  before += memory(width, height);
  after += memory(w, h);
  console.log(`${index}: ${width}x${height} → ${w}x${h}${flat ? '（1色）' : ''}`);
  if (scale < 1) {
    const small = sharp(data).resize(w, h, { fit: 'fill', kernel: flat ? 'nearest' : 'lanczos3' });
    chunks[image.bufferView] = await small.toFormat(image.mimeType.split('/')[1], { quality: 90 }).toBuffer();
  }
}

// 並べ直して書き出す。区切りは4バイト
const padded = (data, fill) => Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4, fill)]);
let offset = 0;
const body = Buffer.concat(chunks.map((chunk, index) => {
  const data = padded(chunk, 0);
  Object.assign(json.bufferViews[index], { byteOffset: offset, byteLength: chunk.length });
  offset += data.length;
  return data;
}));
json.buffers[0].byteLength = body.length;
const head = padded(Buffer.from(JSON.stringify(json)), 0x20);
const chunk = (type, data) => {
  const header = Buffer.alloc(8);
  header.writeUInt32LE(data.length, 0);
  header.writeUInt32LE(type, 4);
  return Buffer.concat([header, data]);
};
const parts = Buffer.concat([chunk(0x4e4f534a, head), chunk(0x004e4942, body)]);
const header = Buffer.alloc(12);
header.write('glTF', 0, 'latin1');
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + parts.length, 8);
writeFileSync(output, Buffer.concat([header, parts]));
console.log(`GPU ${before.toFixed(1)} → ${after.toFixed(1)} MB、ファイル ${(source.length / 1048576).toFixed(2)} → ${((12 + parts.length) / 1048576).toFixed(2)} MB`);
