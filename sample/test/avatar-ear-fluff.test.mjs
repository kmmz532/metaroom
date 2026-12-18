import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import sharp from 'sharp';

for (const name of ['kernel', 'pixel', 'shell', 'voxel'])
  test(`${name}: 耳の毛は、髪と別の部分として塗り分ける`, async () => {
    const file = await readFile(new URL(`../avatars/${name}.vrm`, import.meta.url));
    const length = file.readUInt32LE(12);
    const json = JSON.parse(file.toString('utf8', 20, 20 + length));
    const view = (index) => {
      const { byteOffset = 0, byteLength } = json.bufferViews[index];
      return file.subarray(28 + length + byteOffset, 28 + length + byteOffset + byteLength);
    };
    const { zones, masks } = json.extras.customize;
    assert.ok(masks.hair.zones.includes('earFluff'));
    const { data, info } = await sharp(view(masks.hair.view)).raw().toBuffer({ resolveWithObject: true });
    const ears = json.meshes.find((mesh) => mesh.name === 'Ears').primitives[0];
    const { bufferView, count } = json.accessors[ears.attributes.TEXCOORD_0];
    const uv = view(bufferView);
    const counts = {};
    for (let i = 0; i < count; i++) {
      const x = Math.floor((uv.readUInt16LE(i * 4) / 65535) * info.width);
      const y = Math.floor((uv.readUInt16LE(i * 4 + 2) / 65535) * info.height);
      const pixel = (y * info.width + x) * info.channels;
      const zone = zones[data[pixel] - 1]?.id;
      counts[zone] = (counts[zone] ?? 0) + 1;
      if (zone === 'earFluff') assert.equal(data[pixel + 1], 0);
    }
    assert.deepEqual(counts, { hair: 314, earFluff: 879 });
  });
