import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import sharp from 'sharp';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { exportCustomizedVrm } from '../../src/plugins/avatar-customize/vrm-export.js';

const documentOf = (bytes) => {
  const view = new DataView(bytes);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, view.getUint32(12, true))));
};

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
  assert.ok(Number.isInteger(meshAt('Kimono')));
  assert.ok(Number.isInteger(meshAt('Hakama Pants')));
  const face = model.nodes.find((node) => node.name === 'Face');
  const targets = model.meshes[face.mesh].extras.targetNames;
  assert.equal(face.weights[targets.indexOf('eyes_narrower')], 1);
  assert.equal(face.weights[targets.indexOf('eyes_sharp')], 0);
  const hair = model.materials.find((material) => material.name === 'hair');
  const baked = hair.pbrMetallicRoughness.baseColorTexture.index;
  assert.ok(baked >= original.textures.length);
  const legacy = model.extensions.VRM.materialProperties.find((material) => material.name === 'hair');
  assert.equal(legacy.textureProperties._MainTex, baked);
  assert.equal(legacy.textureProperties._ShadeTexture, baked);
  assert.equal(model.extras.customize, undefined);
  for (const key of ['meta', 'humanoid', 'secondaryAnimation', 'blendShapeMaster'])
    assert.deepEqual(model.extensions.VRM[key], original.extensions.VRM[key]);

  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'testTexture', loadTexture: async () => new Texture() }));
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const { userData: { vrm } } = await loader.parseAsync(output, '');
  assert.ok(vrm.humanoid.getRawBoneNode('head'));
  assert.ok(vrm.expressionManager.getExpression('blink'));
  let wornKimono = false;
  vrm.scene.traverse((object) => {
    assert.ok(!(object.isMesh && object.name === 'Jacket'));
    if (object.isMesh && object.name === 'Kimono') wornKimono = true;
  });
  assert.ok(wornKimono);
});
