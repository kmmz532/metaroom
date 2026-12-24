import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import sharp from 'sharp';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { exportCustomizedVrm } from '../../src/plugins/avatar-customize/vrm-export.js';
import { applyShape } from '../../src/plugins/avatar-customize/vrm-shape.js';
import { compactVrm } from '../../src/plugins/avatar-customize/vrm-compact.js';

const documentOf = (bytes) => {
  const view = new DataView(bytes);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, view.getUint32(12, true))));
};

function packGlb(model, binary) {
  const json = Buffer.from(JSON.stringify(model));
  const jsonPadding = (4 - json.length % 4) % 4;
  const binPadding = (4 - binary.length % 4) % 4;
  const jsonChunk = Buffer.concat([json, Buffer.alloc(jsonPadding, 0x20)]);
  const binChunk = Buffer.concat([Buffer.from(binary), Buffer.alloc(binPadding)]);
  const output = Buffer.alloc(12 + 8 + jsonChunk.length + 8 + binChunk.length);
  output.writeUInt32LE(0x46546c67, 0);
  output.writeUInt32LE(2, 4);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(jsonChunk.length, 12);
  output.writeUInt32LE(0x4e4f534a, 16);
  jsonChunk.copy(output, 20);
  const binHeader = 20 + jsonChunk.length;
  output.writeUInt32LE(binChunk.length, binHeader);
  output.writeUInt32LE(0x004e4942, binHeader + 4);
  binChunk.copy(output, binHeader + 8);
  return output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength);
}

async function encodeTexture(image, mask, recolor) {
  const { data, info } = await sharp(Buffer.from(await image.arrayBuffer())).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  const maskPixels = await sharp(Buffer.from(await mask.arrayBuffer())).ensureAlpha().raw().toBuffer();
  const pixels = new Uint8ClampedArray(data);
  recolor(pixels, maskPixels);
  assert.notDeepEqual(Buffer.from(pixels), data);
  assert.ok(data.every((value, i) => i % 4 !== 3 || pixels[i] === value), 'alpha is preserved');
  return new Blob([await sharp(pixels, { raw: info }).png().toBuffer()], { type: 'image/png' });
}

test('a new skin colour also reaches the shade picture and leaves the whites of the eyes alone', async () => {
  const file = await readFile(new URL('../avatars/kernel.vrm', import.meta.url));
  const source = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const output = await (await exportCustomizedVrm(source, { colors: { skin: '#8a5a3c' } }, { encodeTexture })).arrayBuffer();
  const pixelsOf = async (bytes, slot) => {
    const model = documentOf(bytes);
    const { textureProperties } = model.extensions.VRM.materialProperties.find(({ name }) => name === 'head');
    assert.notEqual(textureProperties._MainTex, textureProperties._ShadeTexture);
    const view = model.bufferViews[model.images[model.textures[textureProperties[slot]].source].bufferView];
    const start = 28 + new DataView(bytes).getUint32(12, true) + (view.byteOffset ?? 0);
    const { data, info } = await sharp(Buffer.from(bytes, start, view.byteLength)).removeAlpha().raw()
      .toBuffer({ resolveWithObject: true });
    return (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
  };
  const [before, after] = await Promise.all([source, output].map((bytes) => pixelsOf(bytes, '_ShadeTexture')));
  const lit = await pixelsOf(output, '_MainTex');
  // The white of an eye, then the chin
  const near = (a, b) => a.every((value, i) => Math.abs(value - b[i]) <= 2);
  assert.ok(near(after(60, 240), before(60, 240)), `${after(60, 240)}`);
  assert.ok(!near(after(256, 140), before(256, 140)));
  assert.ok(after(256, 140).every((value, i) => value < lit(256, 140)[i]), 'the shade stays darker');
});

test('customized Voxel VRM bakes colors, shapes and wardrobe and reloads with its rig', async () => {
  const file = await readFile(new URL('../avatars/voxel.vrm', import.meta.url));
  const source = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const original = documentOf(source);
  const output = await (await exportCustomizedVrm(source, {
    colors: { hair: '#224466' },
    choices: { top: 'kimono', bottom: 'hakamaPants', eyes: 'narrower' }
  }, { encodeTexture })).arrayBuffer();
  const model = documentOf(output);
  const meshAt = (name) => model.nodes.find((node) => node.name === name).mesh;
  assert.equal(meshAt('Jacket'), undefined);
  assert.equal(meshAt('Shirt'), undefined);
  assert.equal(meshAt('Maid Skirt'), undefined);
  assert.ok(!model.meshes.some(({ name }) => ['Jacket', 'Shirt', 'Maid Skirt'].includes(name)));
  assert.ok(model.accessors.length < original.accessors.length);
  assert.ok(output.byteLength < source.byteLength);
  assert.ok(Number.isInteger(meshAt('Kimono')));
  assert.ok(Number.isInteger(meshAt('Hakama Pants')));
  const face = model.nodes.find((node) => node.name === 'Face');
  const targets = model.meshes[face.mesh].extras.targetNames;
  assert.ok(!targets.includes('eyes_narrower'), 'baked morph target is removed');
  assert.equal(face.weights[targets.indexOf('eyes_sharp')], 0);
  const hair = model.materials.find((material) => material.name === 'hair');
  const baked = hair.pbrMetallicRoughness.baseColorTexture.index;
  assert.equal(model.images[model.textures[baked].source].mimeType, 'image/png');
  const legacy = model.extensions.VRM.materialProperties.find((material) => material.name === 'hair');
  assert.equal(legacy.textureProperties._MainTex, baked);
  assert.equal(legacy.textureProperties._ShadeTexture, baked);
  assert.equal(model.extras.customize, undefined);
  for (const key of ['meta', 'humanoid', 'secondaryAnimation'])
    assert.deepEqual(model.extensions.VRM[key], original.extensions.VRM[key]);
  const expressionMeshes = (document) => document.extensions.VRM.blendShapeMaster.blendShapeGroups.map((group) =>
    group.binds.map(({ mesh, index, weight }) => [document.meshes[mesh].name, index, weight])
  );
  assert.deepEqual(expressionMeshes(model), expressionMeshes(original));

  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'testTexture', loadTexture: async () => new Texture() }));
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const [{ parser: before }, { parser: after, userData: { vrm } }] = await Promise.all([
    loader.parseAsync(source, ''), loader.parseAsync(output, '')
  ]);
  for (const name of ['Face', 'Lens']) {
    const baseMesh = original.meshes.find((mesh) => mesh.name === name);
    const bakedMesh = model.meshes[meshAt(name)];
    const target = baseMesh.extras.targetNames.indexOf('eyes_narrower');
    for (const [i, primitive] of baseMesh.primitives.entries()) {
      const [base, delta, result] = await Promise.all([
        before.getDependency('accessor', primitive.attributes.POSITION),
        before.getDependency('accessor', primitive.targets[target].POSITION),
        after.getDependency('accessor', bakedMesh.primitives[i].attributes.POSITION)
      ]);
      assert.ok(delta.array.some((value) => value !== 0), name);
      assert.ok(result.array.every((value, j) => value === Math.fround(base.array[j] + delta.array[j])), name);
    }
  }
  assert.ok(vrm.humanoid.getRawBoneNode('head'));
  assert.ok(vrm.expressionManager.getExpression('blink'));
  let wornKimono = false;
  vrm.scene.traverse((object) => {
    assert.ok(!(object.isMesh && object.name === 'Jacket'));
    if (object.isMesh && object.name === 'Kimono') wornKimono = true;
  });
  assert.ok(wornKimono);
});

test('default outfit export removes the unused wardrobe material and texture', async () => {
  const file = await readFile(new URL('../avatars/shell.vrm', import.meta.url));
  const output = await (await exportCustomizedVrm(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), {}
  )).arrayBuffer();
  const model = documentOf(output);
  assert.ok(!model.meshes.some(({ name }) => name === 'Kimono'));
  assert.ok(!model.materials.some(({ name }) => name === 'wardrobe'));
  assert.ok(!model.images.some(({ name }) => name === 'wardrobe'));
  assert.ok(output.byteLength < file.byteLength);
});

test('hidden wardrobe hides its subtree and dangling springs are dropped', () => {
  const model = {
    extensionsUsed: ['VRM'],
    extensions: { VRM: { secondaryAnimation: {
      boneGroups: [{ root: 1 }, { root: 3 }],
      colliderGroups: [{ colliders: [{ node: 2 }, { node: 3 }] }]
    } } },
    nodes: [
      { name: 'Root', children: [1, 3] },
      { name: 'Kimono', mesh: 0, children: [2] },
      { name: 'KimonoCharm', mesh: 1 },
      { name: 'Body', mesh: 2 }
    ],
    meshes: [{ primitives: [{ attributes: {} }] }, { primitives: [{ attributes: {} }] }, { primitives: [{ attributes: {} }] }],
    accessors: [], bufferViews: []
  };
  const definition = { choices: [], toggles: [{ id: 'kimono', nodes: ['Kimono'] }] };
  const hidden = applyShape(model, definition, { choices: {}, hidden: ['kimono'] }, () => new Uint8Array(), () => 0);
  assert.equal(model.nodes[1].mesh, undefined);
  assert.equal(model.nodes[2].mesh, undefined, 'child decoration is removed too');
  assert.equal(model.nodes[3].mesh, 2);
  compactVrm(model, () => new Uint8Array(), hidden);
  const secondary = model.extensions.VRM.secondaryAnimation;
  assert.deepEqual(secondary.boneGroups, [{ root: 3 }]);
  assert.deepEqual(secondary.colliderGroups, [{ colliders: [{ node: 3 }] }]);
  assert.equal(model.meshes.length, 1);
});

test('morph bake also bakes normals', () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const deltaP = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const deltaN = new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]);
  const views = [positions, normals, deltaP, deltaN].map((a) => new Uint8Array(a.buffer));
  const accessor = (bufferView) => ({ bufferView, componentType: 5126, count: 3, type: 'VEC3' });
  const model = {
    extensions: {},
    nodes: [{ name: 'Face', mesh: 0 }],
    meshes: [{ extras: { targetNames: ['narrow'] }, primitives: [{
      attributes: { POSITION: 0, NORMAL: 1 },
      targets: [{ POSITION: 2, NORMAL: 3 }]
    }] }],
    accessors: [accessor(0), accessor(1), accessor(2), accessor(3)],
    bufferViews: views.map((view) => ({ byteLength: view.byteLength }))
  };
  const definition = { choices: [{ id: 'eyes', value: 'normal', options: [
    { id: 'normal', nodes: [] }, { id: 'narrow', nodes: [], morphs: { narrow: 1 } }
  ] }], toggles: [] };
  const appended = [];
  applyShape(model, definition, { choices: { eyes: 'narrow' }, hidden: [] },
    (index) => views[index], (data) => { appended.push(data); return views.length + appended.length - 1; });
  const primitive = model.meshes[0].primitives[0];
  const bakedNormal = new Float32Array(appended[model.accessors[primitive.attributes.NORMAL].bufferView - views.length].buffer);
  assert.ok(Math.abs(bakedNormal[0] - Math.SQRT1_2) < 1e-6, 'normal delta is baked and normalized');
  assert.notEqual(primitive.attributes.NORMAL, 1);
});

test('blunt bangs replace the standard bangs in a customized export', async () => {
  const file = await readFile(new URL('../avatars/kernel.vrm', import.meta.url));
  const source = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const meshesOf = async (value) => new Set(documentOf(await (await exportCustomizedVrm(source, value)).arrayBuffer())
    .nodes.filter(({ mesh }) => mesh !== undefined).map(({ name }) => name));
  const standard = await meshesOf({});
  assert.ok(standard.has('Hair') && standard.has('Hair Bangs') && !standard.has('Hair Blunt'));
  const blunt = await meshesOf({ choices: { hair: 'parallelHair' } });
  assert.ok(blunt.has('Hair') && blunt.has('Hair Blunt') && !blunt.has('Hair Bangs'));
});
