import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import { createSharedExpressions } from '@metaroom/avatar/avatar-vrm-runtime.js';
import { adjustableExpressions, collectExpressions } from '@metaroom/avatar/avatar-expression-state.js';
import { createAppearanceProvider, createCustomizer, readCustomization } from '../../src/plugins/avatar-customize/model.js';
import { createDefaultAvatars } from '../../src/avatar/default-avatars.js';
import { annotateSharedGaze } from '../../src/avatar/shared-gaze.js';

test('the standard avatar pool applies customization only through a registered appearance provider', async () => {
  const bytes = await readFile(new URL('../avatars/voxel.vrm', import.meta.url));
  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'testTexture', loadTexture: async () => new Texture() }));
  loader.register((parser) => new VRMLoaderPlugin(parser));
  let provider;
  const pool = createDefaultAvatars({
    models: [{ id: 'voxel', url: '' }],
    prepare: () => ({ imageEntries: [], clothTargets: [], textures: {}, anisotropy: 1 }),
    appearance: () => provider,
    load: async () => {
      const { parser, userData } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
      return { parser, vrm: userData.vrm };
    }
  });
  const plain = await pool.acquire('voxel');
  assert.equal(plain.customization, null);
  plain.release();

  provider = createAppearanceProvider();
  const ref = await pool.acquire('voxel');
  try {
    assert.equal(ref.root.getObjectByName('Kimono').visible, false);
    await ref.customize({ choices: { top: 'kimono' } });
    assert.equal(ref.root.getObjectByName('Kimono').visible, true);
    assert.equal(ref.root.getObjectByName('Jacket').visible, false);
  } finally {
    ref.release();
  }
});

for (const name of ['kernel', 'pixel', 'shell', 'voxel']) {
  test(`${name}: wardrobe choices and face effects survive the default VRM loader`, async () => {
    const bytes = await readFile(new URL(`../avatars/${name}.vrm`, import.meta.url));
    const loader = new GLTFLoader();
    // Load the real rig and morphs without requiring browser image decoding in Node.
    loader.register(() => ({ name: 'testTexture', loadTexture: async () => new Texture() }));
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const { parser, userData: { vrm } } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const root = vrm.scene;
    const definition = readCustomization(parser);
    const customizer = createCustomizer(definition, root);
    const visible = (name) => {
      const definition = parser.json.nodes.find((node) => node.name === name);
      // GLTFLoader sanitizes names and may suffix them when reserving names for primitives.
      const object = [...parser.associations].find(([object, ref]) => ref.nodes === parser.json.nodes.indexOf(definition) && object.isObject3D)?.[0];
      assert.ok(object, name);
      return object.visible;
    };
    assert.equal(visible('Jacket'), true);
    assert.equal(visible('Kimono'), false);
    await customizer.set({ choices: { top: 'kimono', bottom: 'hakamaPants' } });
    assert.equal(visible('Kimono'), true);
    assert.equal(visible('Hakama Pants'), true);
    assert.equal(visible('Jacket'), false);
    assert.equal(visible('Shirt'), false);
    await customizer.set({ choices: { top: 'maidBlouse', bottom: 'maidSkirt' } });
    assert.equal(visible('Maid Blouse'), true);
    assert.equal(visible('Maid Skirt'), true);
    assert.equal(visible('Hakama Pants'), false);
    await customizer.set({ choices: { top: 'kimono', bottom: 'hakamaSkirt' }, hidden: ['jacket', 'bottom'] });
    assert.equal(visible('Kimono'), false);
    assert.equal(visible('Hakama Skirt'), false);
    assert.equal(visible('Shirt'), true);
    await customizer.set(null);
    assert.equal(visible('Jacket'), true);
    customizer.dispose();

    collectExpressions(root, vrm);
    const available = new Set(adjustableExpressions().map(({ id }) => id));
    assert.ok(available.has('browSad'));
    const copy = root.clone();
    annotateSharedGaze(root, copy, { root, vrm });
    // 照れと青ざめは普段は透明で、表情の強さに応じて見える。同じモデルのほかの参加者には影響しない
    const opacities = (model) => {
      const found = {};
      model.traverse((o) => { if (o.isMesh && ['blush', 'pale'].includes(o.material.name)) found[o.material.name] = o.material.opacity; });
      return found;
    };
    const other = root.clone();
    annotateSharedGaze(root, other, { root, vrm });
    createSharedExpressions(other);
    assert.deepEqual(opacities(root), { blush: 0, pale: 0 });
    const shared = createSharedExpressions(copy);
    for (const id of ['blush', 'pale', 'sweat']) {
      assert.ok(available.has(id));
      assert.equal(shared.targets.get(id), id);
      shared.expressionManager.setValue(id, 1);
      shared.expressionManager.update();
      const morphs = shared.expressionManager.getExpression(id).binds.filter((bind) => bind.primitives);
      assert.ok(morphs.length);
      assert.ok(morphs.every(({ primitives, index }) => primitives.every((mesh) => mesh.morphTargetInfluences[index] === 1)));
    }
    assert.deepEqual(opacities(copy), { blush: 1, pale: 1 });
    assert.deepEqual(opacities(other), { blush: 0, pale: 0 });
    assert.deepEqual(opacities(root), { blush: 0, pale: 0 });
    vrm.expressionManager.setValue('blush', 0.5);
    vrm.expressionManager.update();
    assert.deepEqual(opacities(root), { blush: 0.5, pale: 0 });
    collectExpressions(null, null);
  });
}
