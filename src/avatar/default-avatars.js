// ほかの参加者が使用している標準アバターの用意。
// 標準アバターのファイルは全員が取得できるため、本体を送受信せず、モデルの id だけを知らせ合い、各自で読み込む
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { setupNaturalPoseAndBones } from '@metaroom/avatar/avatar-bones.js';
import {
  AVATAR_HEIGHT,
  collectAvatarParts,
  normalizeAvatarSize,
  prepareAvatarMeshes
} from '@metaroom/avatar/avatar-convert.js';
import { borrowLocalAvatar } from '@metaroom/avatar/avatar-share.js';
import { annotateSharedVrm } from '@metaroom/avatar/avatar-shared-rig.js';

// モデルを、指定した身長に合わせて wrapper に入れる
export function fitAvatar(wrapper, model, height) {
  normalizeAvatarSize(wrapper, model);
  model.scale.multiplyScalar(height / AVATAR_HEIGHT);
  model.position.multiplyScalar(height / AVATAR_HEIGHT);
  wrapper.updateMatrixWorld(true);
}

async function loadVrm(url) {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const { vrm } = (await loader.loadAsync(url)).userData;
  if (!vrm) throw new Error('VRM ではありません');
  return vrm;
}

// models: [{ id, url, height }]、prepare(): 材質の変換に渡す { textures, anisotropy }。
// 読み込んだモデルは保持し、参加者ごとに骨だけを複製する
export function createDefaultAvatars({ models, prepare, load = loadVrm }) {
  const templates = new Map();

  async function createTemplate({ url, height = AVATAR_HEIGHT }) {
    const vrm = await load(url);
    VRMUtils.rotateVRM0(vrm);
    const model = vrm.scene;
    const root = new THREE.Group();
    root.add(model);
    const overlays = prepareAvatarMeshes(model, {
      imageEntries: [],
      texturePool: [],
      clothTargets: [],
      unityMatTexGuidMap: new Map(),
      ...prepare(),
      vrmInstance: vrm
    });
    for (const { source, overlay } of overlays) source.parent.add(overlay);
    const rig = setupNaturalPoseAndBones(model, vrm);
    fitAvatar(root, model, height);
    return { root, vrm, rig, parts: collectAvatarParts(model) };
  }

  return {
    has: (id) => models.some((m) => m.id === id),
    // 表示に使うアバターの参照（AvatarPool.acquire と同じ形式）を返す
    async acquire(id) {
      const model = models.find((m) => m.id === id);
      if (!model) throw new Error(`標準アバターがありません: ${id}`);
      if (!templates.has(id)) {
        const loading = createTemplate(model);
        templates.set(id, loading);
        loading.catch(() => templates.delete(id));
      }
      const template = await templates.get(id);
      const { root, release } = borrowLocalAvatar(template.root, (source, target) => {
        const sources = [];
        const targets = [];
        source.traverse((o) => sources.push(o));
        target.traverse((o) => targets.push(o));
        annotateSharedVrm(source, target, template);
        template.parts.forEach((part, index) => {
          const node = targets[sources.indexOf(part.target)];
          if (node) node.userData.sharedPart = index;
        });
      });
      return { root, release };
    }
  };
}
