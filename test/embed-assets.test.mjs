import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { embedAssets } from '../src/tools/embed-assets.mjs';

const bytes = (text) => new TextEncoder().encode(text);
const gltf = (value) => bytes(JSON.stringify({ asset: { version: '2.0' }, ...value }));
const glb = (value) => {
  const json = Buffer.from(gltf(value));
  const head = Buffer.alloc(20);
  [0x46546c67, 2, 20 + json.length, json.length, 0x4e4f534a].forEach((n, i) => head.writeUInt32LE(n, i * 4));
  return new Uint8Array(Buffer.concat([head, json]));
};
const load = (script) => { const scope = {}; new Function('globalThis', script)(scope); return scope.MetaroomAssets; };
const decode = (url) => Buffer.from(url.split(',')[1], 'base64').toString();

test('素材を、拡張子を除いた名前のデータURLにまとめる', () => {
  const { script, assets, warnings } = embedAssets(new Map([['sounds/bell.mp3', bytes('bell')], ['train.glb', glb({})], ['LICENSE.txt', bytes('CC0')], ['old.fbx', bytes('x')]]));
  const made = load(script);
  assert.deepEqual(assets.map(({ name }) => name), ['sounds/bell', 'train']);
  assert.equal(made['sounds/bell'], `data:audio/mpeg;base64,${btoa('bell')}`);
  assert.match(made.train, /^data:model\/gltf-binary;base64,/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /old\.fbx/);
});

test('.gltf が参照する .bin と画像を中に入れ、単独の素材にはしない', () => {
  const { script, assets } = embedAssets(new Map([
    ['car/car.gltf', gltf({ buffers: [{ uri: 'car.bin' }], images: [{ uri: '../img/red%20paint.png' }] })],
    ['car/car.bin', bytes('shape')], ['img/red paint.png', bytes('paint')]
  ]));
  assert.deepEqual(assets.map(({ name }) => name), ['car/car']);
  const model = JSON.parse(decode(load(script)['car/car']));
  assert.equal(decode(model.buffers[0].uri), 'shape');
  assert.equal(decode(model.images[0].uri), 'paint');
});

test('使えない素材は、理由を示す', () => {
  assert.throws(() => embedAssets(new Map([['a.gltf', gltf({ buffers: [{ uri: 'a.bin' }] })]])), /a\.bin がありません/);
  assert.throws(() => embedAssets(new Map([['a.png', bytes('1')], ['a.mp3', bytes('2')]])), /同じ名前/);
  assert.throws(() => embedAssets(new Map([['a.glb', bytes('<!DOCTYPE HTML><html></html>')]])), /形式ではありません/);
  assert.match(embedAssets(new Map([['a.glb', glb({ extensionsRequired: ['KHR_draco_mesh_compression'] })]])).warnings[0], /圧縮/);
  assert.match(embedAssets(new Map([['a.glb', glb({ images: [{ uri: 'skin.png' }] })]])).warnings[0], /skin\.png/);
});

test('コマンドで、フォルダーから assets.js を作る', () => {
  const folder = mkdtempSync(join(tmpdir(), 'embed-'));
  try {
    mkdirSync(join(folder, 'in', 'images'), { recursive: true });
    writeFileSync(join(folder, 'in', 'images', '海.png'), 'sea');
    const tool = fileURLToPath(new URL('../src/tools/embed-assets.mjs', import.meta.url));
    execFileSync(process.execPath, [tool, 'in', 'out.js'], { cwd: folder });
    assert.equal(decode(load(readFileSync(join(folder, 'out.js'), 'utf8'))['images/海']), 'sea');
    const failed = spawnSync(process.execPath, [tool], { cwd: folder, encoding: 'utf8' });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /使用方法/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
