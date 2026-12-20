import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import sharp from 'sharp';

for (const name of ['kernel', 'pixel', 'shell', 'voxel'])
  test(`${name}: 塗り分けの画像の番号は、色の部分の並びと一致する`, async () => {
    const file = await readFile(new URL(`../avatars/${name}.vrm`, import.meta.url));
    const length = file.readUInt32LE(12);
    const json = JSON.parse(file.toString('utf8', 20, 20 + length));
    const { zones, masks } = json.extras.customize;
    const painted = new Set();
    for (const [material, mask] of Object.entries(masks)) {
      const { byteOffset = 0, byteLength } = json.bufferViews[mask.view];
      const start = 28 + length + byteOffset;
      const { data, info } = await sharp(file.subarray(start, start + byteLength))
        .raw()
        .toBuffer({ resolveWithObject: true });
      const numbers = new Set();
      for (let i = 0; i < data.length; i += info.channels) numbers.add(data[i]).add(data[i + 1]);
      numbers.delete(0);
      const found = [...numbers].map((number) => zones[number - 1]?.id);
      assert.deepEqual(found.sort(), [...mask.zones].sort(), material);
      for (const id of found) painted.add(id);
    }
    assert.deepEqual([...painted].sort(), zones.map(({ id }) => id).sort());
  });
