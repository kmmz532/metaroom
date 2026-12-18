import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('./public/garden-materials/', import.meta.url);
await mkdir(root, { recursive: true });
for (const [name, id] of Object.entries({ stone: 'pavement_02', grass: 'grass_ground' })) {
  const response = await fetch('https://api.polyhaven.com/files/' + id, { headers: { 'User-Agent': 'Metaroom-Sample-AssetBuild/1.0' } });
  if (!response.ok) throw new Error('Poly Haven metadata: ' + response.status);
  const files = await response.json();
  for (const [kind, key] of Object.entries({ color: 'diff', normal: 'nor_gl', roughness: 'rough' })) {
    const file = files[key]?.['1k']?.jpg;
    if (!file?.url || !file.md5) throw new Error('Missing texture: ' + id + '/' + key);
    const target = new URL(name + '-' + kind + '.jpg', root);
    const valid = bytes => createHash('md5').update(bytes).digest('hex') === file.md5;
    const existing = await readFile(target).catch(() => null);
    if (existing && valid(existing)) continue;
    const download = await fetch(file.url);
    if (!download.ok) throw new Error('Texture download: ' + download.status);
    const bytes = Buffer.from(await download.arrayBuffer());
    if (!valid(bytes)) throw new Error('Texture integrity mismatch');
    await writeFile(target, bytes);
  }
}
await writeFile(new URL('LICENSE.txt', root), 'Poly Haven — CC0 1.0\nhttps://polyhaven.com/a/pavement_02\nhttps://polyhaven.com/a/grass_ground\n');
