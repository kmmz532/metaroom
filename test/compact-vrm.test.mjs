import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { compactVrm } from '../src/vite/compact-vrm.js';

const dir = new URL('../sample/avatars/', import.meta.url);

for (const file of readdirSync(dir).filter((name) => name.endsWith('.vrm')))
  test(`${file}: 丸めても、頂点の値のほかは変わらず、圧縮後に小さくなる`, () => {
    const source = readFileSync(new URL(file, dir));
    const before = Buffer.from(source);
    const result = compactVrm(source);
    assert.ok(source.equals(before), '渡したデータを書き換えない');
    assert.equal(result.length, source.length);
    const jsonEnd = 20 + source.readUInt32LE(12);
    assert.ok(result.subarray(0, jsonEnd).equals(source.subarray(0, jsonEnd)));
    const json = JSON.parse(source.toString('utf8', 20, jsonEnd));
    // 丸める値を含まない範囲（画像・ボーン・重み・面）は、1バイトも変わらない
    const start = jsonEnd + 8;
    const rounded = new Set();
    for (const { primitives } of json.meshes)
      for (const { attributes, targets = [] } of primitives)
        for (const index of [attributes.POSITION, attributes.NORMAL, attributes.TEXCOORD_0, ...targets.map((t) => t.POSITION)]) {
          const accessor = json.accessors[index];
          for (const view of [accessor.bufferView, accessor.sparse?.values.bufferView]) if (view !== undefined) rounded.add(view);
        }
    json.bufferViews.forEach(({ byteOffset = 0, byteLength }, view) => {
      const range = [start + byteOffset, start + byteOffset + byteLength];
      if (!rounded.has(view)) return assert.ok(result.subarray(...range).equals(source.subarray(...range)), `bufferView ${view}`);
      let error = 0;
      for (let at = range[0]; at < range[1]; at += 4) error = Math.max(error, Math.abs(result.readFloatLE(at) - source.readFloatLE(at)));
      assert.ok(error <= 1 / 1024 + 1e-7, `bufferView ${view}: ${error}`);
    });
    assert.ok(gzipSync(result).length < gzipSync(source).length * 0.9);
  });

test('GLB でないデータは、そのまま返す', () => {
  const bytes = Buffer.from('not a model, but long enough to look at');
  assert.equal(compactVrm(bytes), bytes);
});
