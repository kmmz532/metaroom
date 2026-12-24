import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { isMainThread, Worker, workerData } from 'node:worker_threads';
import { createVrcInput } from '../../src/plugins/avatar-export-for-vrc/plan.js';
import { encodeTexture, images, readModel } from './vrc-export-codec.mjs';

async function verify(id) {
  const value = {
    colors: { hair: '#2244ff' },
    choices: { top: 'kimono', bottom: 'hakamaPants', eyes: 'narrower', hair: 'parallelHair' },
    hidden: ['ears'],
    paint: [{ material: 'hair', color: '#ff0000', size: 0.03, points: [[0.5, 0.5]] }]
  };
  const bytes = await readFile(new URL(`../avatars/${id}.vrm`, import.meta.url));
  const definition = readModel(bytes).extras.customize;
  for (const quest of [false, true]) {
    const bundle = await createVrcInput({
      source: new Blob([bytes]), value, definition, name: id, label: (_, item) => item.id, encodeTexture, images, quest, features: { colors: true }
    });
    const bits = bundle.parameters.reduce((sum, parameter) => sum + (parameter.toggle ? 1 : 8), 0) +
      bundle.colors.length * 8;
    assert.ok(bits <= 256, `${id} quest=${quest} bits ${bits}`);
    assert.equal(new Set(bundle.parameters.map(({ name }) => name)).size, bundle.parameters.length);
    assert.ok(bundle.physBones.length > 0, `${id} physBones`);
    // Unity looks up every layer node by name and fails on a missing one.
    const exported = readModel(Buffer.from(bundle.vrm, 'base64'));
    const names = exported.nodes.map(({ name }) => name);
    const shapes = new Set(exported.meshes.flatMap(({ extras }) => extras.targetNames));
    for (const shape of bundle.layers.flatMap(({ shapes: used }) => used)) assert.ok(shapes.has(shape), `${id} shape ${shape}`);
    for (const node of bundle.layers.flatMap(({ nodes }) => nodes))
      assert.equal(names.filter((name) => name === node).length, 1, `${id} node ${node}`);
  }
}

// The avatars are independent, so each one runs on its own thread.
if (!isMainThread) await verify(workerData);
else test('VRChat exports of every default avatar stay inside the parameter budget', async () => {
  const source = await readFile(new URL('../../src/plugins/avatar-export-for-vrc/com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs', import.meta.url), 'utf8');
  // Colour layers animate _ZoneColor<index>, which only the surface
  // material has; the outline companion must not be a target.
  assert.doesNotMatch(source, /material\.name == name \+ " \(Outline\)"/);
  await Promise.all(['kernel', 'shell', 'pixel', 'voxel'].map((id) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: id });
    worker.on('error', reject);
    worker.on('exit', (code) => code ? reject(new Error(`${id} exited with ${code}`)) : resolve());
  })));
});
