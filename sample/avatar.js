// VRM のアバターを読み込み、プレイヤーの見た目をカプセルから差し替える。
// 読み込みは three.js の GLTFLoader と three-vrm が行い、姿勢と大きさは @metaroom/avatar の部品で整える
import { setupNaturalPoseAndBones } from '@metaroom/avatar/avatar-bones.js';
import { normalizeAvatarSize } from '@metaroom/avatar/avatar-convert.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export function createAvatarSlot({ player, placeholder }) {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  let current = null; // { wrapper, vrm }

  async function load(file) {
    const url = URL.createObjectURL(file);
    try {
      const gltf = await loader.loadAsync(url);
      const vrm = gltf.userData.vrm;
      if (!vrm) throw new Error('not-vrm');
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.combineSkeletons(gltf.scene);
      // VRM 0.x は後ろ向きで作られているため、+Z を前に揃える
      VRMUtils.rotateVRM0(vrm);
      const wrapper = new THREE.Group();
      wrapper.add(vrm.scene);
      setupNaturalPoseAndBones(vrm.scene, vrm);
      vrm.update(0);
      normalizeAvatarSize(wrapper, vrm.scene);
      vrm.scene.traverse((obj) => (obj.frustumCulled = false));
      unload();
      player.add(wrapper);
      placeholder.visible = false;
      current = { wrapper, vrm };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function unload() {
    if (!current) return;
    player.remove(current.wrapper);
    VRMUtils.deepDispose(current.vrm.scene);
    current = null;
    placeholder.visible = true;
  }

  return {
    load,
    unload,
    loaded: () => Boolean(current),
    update: (dt) => current?.vrm.update(dt)
  };
}
