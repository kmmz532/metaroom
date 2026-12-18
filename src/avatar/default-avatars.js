// ほかの参加者が使用している標準アバターの用意。
// 標準アバターのファイルは全員が取得できるため、本体を送受信せず、モデルの id だけを知らせ合い、各自で読み込む
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { setupNaturalPoseAndBones } from '@metaroom/avatar/avatar-bones.js';
import {
  AVATAR_HEIGHT,
  collectAvatarParts,
  buildTexturePool,
  normalizeAvatarSize,
  prepareAvatarMeshes
} from '@metaroom/avatar/avatar-convert.js';
import { stabilizeVrmSprings } from '@metaroom/avatar/avatar-springs.js';
import { borrowLocalAvatar } from '@metaroom/avatar/avatar-share.js';
import { collectMorphTargets } from '@metaroom/avatar/avatar-expression-state.js';
import { annotateSharedGaze } from './shared-gaze.js';
import { createCustomizer, readCustomization } from './avatar-customize.js';
import { prepareAvatarFiles } from './avatar-file-preparation.js';
import { parseAvatarModel } from './avatar-model-parser.js';
import { applyBlendShapeDefaults, pruneMorphTargets } from '@metaroom/avatar/avatar-mesh.js';
import { createAvatarTextures, waitForTextures } from '@metaroom/avatar/avatar-textures.js';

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
  const { parser, userData } = await loader.loadAsync(url);
  if (!userData.vrm) throw new Error('VRM ではありません');
  return { vrm: userData.vrm, definition: readCustomization(parser) };
}

// 読み込み・複製・準備を続けて行うと描画が止まるため、間で描画に譲る
const pause = () => new Promise((resolve) => setTimeout(resolve));

// models: [{ id, url, height }]、prepare(): 材質の変換に渡す { textures, anisotropy }。
// 読み込んだモデルは保持し、参加者ごとに骨だけを複製する
export function createDefaultAvatars({ models, prepare, load = loadVrm }) {
  const templates = new Map();

  async function createTemplate({ url, entries, height = AVATAR_HEIGHT }, options = prepare()) {
    let model, vrm, definition, root, common = {};
    try {
      if (entries) {
        const prepared = await prepareAvatarFiles(entries, options);
        if (!prepared) throw new Error('No supported avatar model');
        ({ model, vrm, definition } = await parseAvatarModel({
          ...prepared, textures: options.textures, loadingUI: { set() {} }, nextFrame: pause
        }));
        common = prepared.common;
        await Promise.race([common.texturesSettled ? common.texturesSettled() : waitForTextures(model), new Promise(resolve => setTimeout(resolve, 1500))]);
        if (!vrm) {
          if (prepared.blendShapeDefaults) applyBlendShapeDefaults(model, prepared.blendShapeDefaults);
          pruneMorphTargets(model);
        }
      } else {
        ({ vrm, definition } = await load(url));
        VRMUtils.rotateVRM0(vrm);
        model = vrm.scene;
      }
      await pause();
      root = new THREE.Group();
      root.add(model);
      const overlays = prepareAvatarMeshes(model, {
        imageEntries: [],
        clothTargets: [],
        ...options,
        ...common,
        unityMatTexGuidMap: common.unityMaterials ?? new Map(),
        texturePool: buildTexturePool(common.imageEntries ?? []),
        vrmInstance: vrm
      });
      for (const { source, overlay } of overlays) source.parent.add(overlay);
      if (definition && !entries) createCustomizer(definition, model); // 標準の見た目にする
      const rig = setupNaturalPoseAndBones(model, vrm);
      fitAvatar(root, model, height);
      if (vrm) stabilizeVrmSprings(vrm);
      return { root, vrm, rig, definition, parts: definition ? [] : collectAvatarParts(model) };
    } catch (error) {
      if (root || model) VRMUtils.deepDispose(root ?? model);
      throw error;
    }
  }

  function annotateTemplate(source, target, template) {
    const sources = [], targets = [];
    source.traverse(node => sources.push(node));
    target.traverse(node => targets.push(node));
    annotateSharedGaze(source, target, template);
    if (!template.vrm) {
      // Do not inherit the local player's module-level expression bindings.
      target.traverse(node => { delete node.userData.sharedExpressionSchema; delete node.userData.sharedExpressions; });
      for (const [id, bindings] of collectMorphTargets(source)) {
        for (const binding of bindings) {
          const node = targets[sources.indexOf(binding.mesh)];
          if (!node?.morphTargetInfluences) continue;
          (node.userData.sharedExpressions ??= []).push({ id, index: binding.index, base: binding.base, weight: binding.weight ?? 1 });
        }
      }
      target.userData.sharedExpressionSchema = 1;
    }
    template.parts.forEach((part, index) => {
      const node = targets[sources.indexOf(part.target)];
      if (node) node.userData.sharedPart = index;
    });
  }

  return {
    has: (id) => models.some((m) => m.id === id),
    // 表示に使うアバターの参照（AvatarPool.acquire と同じ形式）を返す。
    // customize(value) で、カスタマイズの設定を反映する
    async acquire(id) {
      const model = id && typeof id === 'object' && Array.isArray(id.entries) ? id : models.find((m) => m.id === id);
      if (!model) throw new Error(`標準アバターがありません: ${id}`);
      if (model.entries) {
        const options = prepare();
        const textures = createAvatarTextures({ anisotropy: () => options.anisotropy ?? 1 });
        let template, borrowed;
        try {
          template = await createTemplate(model, { ...options, textures });
          borrowed = borrowLocalAvatar(template.root, (source, target) => {
            annotateTemplate(source, target, template);
          });
          const { root, release } = borrowed;
          const customizer = template.definition && createCustomizer(template.definition, root, { shared: true });
          let released = false;
          return {
            root,
            customization: customizer ? { definition: template.definition, get value() { return customizer.value; }, set: value => customizer.set(value) } : null,
            customize: async value => customizer?.set(value),
            release() {
              if (released) return;
              released = true;
              customizer?.dispose();
              release();
              VRMUtils.deepDispose(template.root);
              textures.retire();
              textures.release();
            }
          };
        } catch (error) {
          borrowed?.release();
          if (template) VRMUtils.deepDispose(template.root);
          textures.retire();
          textures.release();
          throw error;
        }
      }
      if (!templates.has(id)) {
        const loading = createTemplate(model);
        templates.set(id, loading);
        loading.catch(() => templates.delete(id));
      }
      const template = await templates.get(id);
      await pause();
      const { root, release } = borrowLocalAvatar(template.root, (source, target) => {
        annotateTemplate(source, target, template);
      });
      const customizer = template.definition && createCustomizer(template.definition, root, { shared: true });
      await pause();
      return {
        root,
        customization: customizer ? {definition:template.definition,get value(){return customizer.value;},set:value=>customizer.set(value)} : null,
        customize: async (value) => customizer?.set(value),
        release() {
          customizer?.dispose();
          release();
        }
      };
    }
  };
}
