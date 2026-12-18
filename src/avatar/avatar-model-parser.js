import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { isExpressionMorph } from '@metaroom/avatar/avatar-expression-state.js';
import { hideInactiveObjects } from '@metaroom/avatar/avatar-unity.js';
import { readCustomization } from './avatar-customize.js';

// Parse a model independently of player state, UI and persistence.
export async function parseAvatarModel({target, manager, urlByName, textures, unityModel, blendShapeDefaults, loadingUI, nextFrame}) {
  const ext = target.name.split('.').pop().toLowerCase();
  if (ext === 'vrm' || ext === 'glb' || ext === 'gltf') {
    const loader = new GLTFLoader(manager);
    if (ext === 'vrm') loader.register((parser) => new VRMLoaderPlugin(parser));
    const buf = await target.blob.arrayBuffer();
    loadingUI.set('parse', 0.1, target.name);
    await nextFrame();
    let gltf;
    try {
      gltf = await loader.parseAsync(buf, '');
    } catch (err) {
      console.error(err);
      throw new Error('GLTF/VRM parse failed', { cause: err });
    }
    const vrm = gltf.userData.vrm || null;
    if (vrm) VRMUtils.rotateVRM0(vrm);
    return { model: vrm ? vrm.scene : gltf.scene, vrm, definition: readCustomization(gltf.parser) };
  } else if (ext === 'fbx') {
    // FBX と MMD の読み込み処理は大きいため、使うときだけ取得する。FBXLoader はシェイプキーの生成を省ける改変版
    const { FBXLoader } = await import('@metaroom/avatar/vendor/FBXLoader.js');
    const loader = new FBXLoader(manager);
    // 使わないシェイプキーは表示後に削除するため、最初から生成しない（数百個あると解析時間の大半を占める）。
    // 生成するのは、表情に使うものと、Unity 側で重みが名前で設定されたものだけ。番号で設定されている場合は全部生成する
    const defaults = blendShapeDefaults;
    if (!defaults) loader.morphTargetFilter = isExpressionMorph;
    else if (defaults.byIndex.size === 0) {
      const named = new Set([...defaults.byName.values()].flatMap((m) => [...m.keys()]));
      loader.morphTargetFilter = (name) => isExpressionMorph(name) || named.has(name);
    }
    const buf = await target.blob.arrayBuffer();
    // FBX の解析は分割できないため、直前に進捗表示を描画しておく
    loadingUI.set('parse', 0.1, `${target.name}（${(buf.byteLength / 1048576).toFixed(1)} MB）`);
    await nextFrame();
    const model = loader.parse(buf, '');
    hideInactiveObjects(model, unityModel.inactive);
    return { model };
  } else {
    urlByName.set(target.name.toLowerCase(), textures.track(target.blob));
    const { MMDLoader } = await import('./mmd-loader.js');
    const loader = new MMDLoader(manager);
    loadingUI.set('parse', 0.1, target.name);
    await nextFrame();
    let mesh;
    try {
      mesh = await loader.loadAsync(target.name);
    } catch (err) {
      console.error(err);
      throw new Error('MMD parse failed', { cause: err });
    }
    return { model: mesh };
  }
}
