// Downloads the garden's Poly Haven maps (1k), verifies them against the published
// MD5 and re-encodes them for the web: the originals are encoded at very high JPEG
// quality (about 4.9 MB in all); re-encoded they are about 1 MB.
// sources.json records the MD5 of each source so unchanged maps are not fetched again.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const root = new URL('./public/garden-materials/', import.meta.url);
await mkdir(root, { recursive: true });
const recordUrl = new URL('sources.json', root);
const record = JSON.parse(await readFile(recordUrl, 'utf8').catch(() => '{}'));
// Normal maps keep more quality; roughness is single-channel.
const encode = {
  color: image => image.jpeg({ quality: 80, mozjpeg: true }),
  normal: image => image.jpeg({ quality: 88, mozjpeg: true }),
  roughness: image => image.greyscale().jpeg({ quality: 80, mozjpeg: true })
};
const aliases = { diff: ['diff', 'Diffuse', 'diffuse', 'albedo'], nor_gl: ['nor_gl', 'Normal', 'normal'], rough: ['rough', 'Rough', 'roughness'] };

for (const [name, id] of Object.entries({ stone: 'pavement_02', grass: 'grass_ground' })) {
  try {
    const response = await fetch('https://api.polyhaven.com/files/' + id, { headers: { 'User-Agent': 'Metaroom-Sample-AssetBuild/1.0' }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Poly Haven metadata: ' + response.status);
    const files = await response.json();
    for (const [kind, key] of Object.entries({ color: 'diff', normal: 'nor_gl', roughness: 'rough' })) {
      const file = aliases[key].map(alias => (files[alias]?.['1k']?.jpg ?? files[alias]?.['1k']?.jpeg)).find(entry => entry?.url);
      if (!file?.url || !file.md5) throw new Error('Missing texture: ' + id + '/' + key + '; available maps: ' + Object.keys(files).join(', '));
      const target = new URL(name + '-' + kind + '.jpg', root);
      const existing = await readFile(target).catch(() => null);
      if (existing && record[name + '-' + kind] === file.md5) continue;
      const download = await fetch(file.url, { signal: AbortSignal.timeout(30000) });
      if (!download.ok) throw new Error('Texture download: ' + download.status);
      const bytes = Buffer.from(await download.arrayBuffer());
      if (createHash('md5').update(bytes).digest('hex') !== file.md5) throw new Error('Texture integrity mismatch');
      await writeFile(target, await encode[kind](sharp(bytes)).toBuffer());
      record[name + '-' + kind] = file.md5;
      await writeFile(recordUrl, JSON.stringify(record, null, 2) + '\n');
    }
  } catch (error) {
    console.warn('Garden material unavailable: ' + id, error.message);
  }
}
await writeFile(new URL('LICENSE.txt', root), 'Poly Haven — CC0 1.0\nhttps://polyhaven.com/a/pavement_02\nhttps://polyhaven.com/a/grass_ground\n');
