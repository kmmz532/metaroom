// 標準アバターを共有アバターとして更新するCPU時間を測る（描画は含まない）。
//   node scripts/bench-avatar.mjs [体数] [フレーム数]
import { readFile } from 'node:fs/promises';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';
import { prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
import { AvatarController } from '../src/avatar/avatar-controller.js';
import { createDefaultAvatars } from '../src/avatar/default-avatars.js';

const count = Number(process.argv[2]) || 8;
const frames = Number(process.argv[3]) || 600;
const pool = createDefaultAvatars({
  models: [{ id: 'pixel', height: 1.545 }],
  prepare: () => ({ imageEntries: [], clothTargets: [], textures: {}, anisotropy: 1 }),
  load: async () => {
    const bytes = await readFile(new URL('../sample/avatars/pixel.vrm', import.meta.url));
    const loader = new GLTFLoader();
    // Nodeでは画像を復号できないため、空のテクスチャで代用する
    loader.register(() => ({ name: 'emptyTexture', loadTexture: async () => new Texture() }));
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const { parser, userData } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    return { parser, vrm: userData.vrm };
  }
});
const refs = [];
for (let i = 0; i < count; i++) {
  const ref = await pool.acquire('pixel');
  ref.height = 1.545;
  prepareRemoteAvatar(ref, { createController: (options) => new AvatarController(options) });
  refs.push(ref);
}

const blinkClock = [1, 0];
const percentile = (values, p) => values[Math.min(values.length - 1, Math.floor(values.length * p))].toFixed(3);
for (const [name, walk] of [['静止', 0], ['歩行', 1]]) {
  const times = [];
  for (let i = 0; i < frames + 120; i++) {
    const start = performance.now();
    for (const ref of refs)
      ref.controller.update(1 / 60, {
        pose: [0, 0, 0, 0, walk, 0, 0, walk * i * 0.1],
        action: { look: [0.2, 0.1], blinkClock },
        actionAge: i / 60
      });
    if (i >= 120) times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  console.log(`${name}: ${count}体 p50 ${percentile(times, 0.5)} ms / p95 ${percentile(times, 0.95)} ms`);
}
