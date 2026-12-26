// AI・NPCなど、自分以外の人物が表示するアバター。読み込み・差し替え・破棄を行う
//
//   const avatar = createCharacterAvatar({ models, parent: scene, renderer, player });
//   await avatar.show('pixel', { custom });      // 準備が終わるまでは前の姿のまま。null は箱型のアバター
//   if (avatar.ref) { entity.place(avatar.ref); entity.render(avatar.ref, dt, action); avatar.update(dt); }
//   avatar.dispose();
//
//   models: [{ id, url, height }] / parent: アバターを入れる親
//   player: createPlayer の戻り値。表情・エモートの設定と、シェーダーの準備を共有する
//   resolveEmote(id, params): エモートの定義。省略すると player のもの
//   appearance(): 着せ替えの仕組み（フック avatar:appearance の値）。なければVRMに書かれた標準の衣装だけを反映する
import * as THREE from 'three';
import { createDefaultAvatar } from '@metaroom/avatar/avatar-convert.js';
import { prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
import { createAvatarTextures } from '@metaroom/avatar/avatar-textures.js';
import { avatarPartPosition } from './view-camera.js';
import { createAppearanceProvider } from '../avatar/appearance-model.js';
import { createControllerFactory } from '../avatar/avatar-controller.js';
import { createDefaultAvatars } from '../avatar/default-avatars.js';
import { createOverheadAnchor } from '../avatar/overhead-anchor.js';

const BOX_HEIGHT = 1.56;

export function createCharacterAvatar({ models, parent, renderer, player, resolveEmote, appearance = () => null }) {
  const anisotropy = () => renderer.capabilities.getMaxAnisotropy();
  const textures = createAvatarTextures({ anisotropy });
  const plain = createAppearanceProvider(() => {});
  const pool = createDefaultAvatars({
    models,
    appearance: () => appearance() ?? plain,
    prepare: () => ({ textures, anisotropy: anisotropy() })
  });
  const createController = createControllerFactory(resolveEmote ? { ...player, resolveEmote } : player);
  let ref = null;
  let latest = 0; // 最後に求められた表示の番号。読み込み中に別の表示を求められたら、古い方は捨てる

  const objectOf = (avatar) => avatar.actor || avatar.root;
  function discard(avatar) {
    if (!avatar) return;
    objectOf(avatar).removeFromParent();
    avatar.release();
  }

  function createBox() {
    const { root, parts } = createDefaultAvatar();
    const actor = new THREE.Group();
    actor.add(root);
    return {
      root,
      actor,
      rig: parts,
      height: BOX_HEIGHT,
      controller: createController({ root, actor, rig: parts, height: BOX_HEIGHT }),
      release() {
        actor.traverse((node) => {
          node.geometry?.dispose();
          node.material?.dispose();
        });
      }
    };
  }

  async function load(model, custom) {
    const next = await pool.acquire(model);
    try {
      await next.customize(custom);
      prepareRemoteAvatar(next, { createController });
      next.overhead = createOverheadAnchor(next.root, next.rig, next.height);
      // 表示した瞬間に描画が止まらないよう、先にシェーダーを準備する
      objectOf(next).visible = false;
      parent.add(objectOf(next));
      await player?.avatar?.prepare?.(objectOf(next));
      return next;
    } catch (error) {
      discard(next);
      throw error;
    }
  }

  return {
    // 表示中のアバター { root, actor, rig, height, controller, customization, … }。まだなければ null
    get ref() { return ref; },
    // シーン内の物。まだなければ null
    get object() { return ref && objectOf(ref); },
    // model は id か { entries }（読み込んだファイル）、null は箱型。wanted() は差し替える直前に呼び、false なら取りやめる。
    // 差し替えたら true、取りやめたら false を返す。差し替えた直後は非表示なので、呼び出し側が object.visible を決める
    async show(model, { custom = null, wanted = () => true } = {}) {
      const request = ++latest;
      const next = model ? await load(model, custom) : createBox();
      try {
        if (request !== latest || !(await wanted()) || request !== latest) {
          discard(next);
          return false;
        }
      } catch (error) {
        discard(next);
        throw error;
      }
      discard(ref);
      ref = next;
      objectOf(ref).visible = false;
      parent.add(objectOf(ref));
      return true;
    },
    // 動く材質を進める
    update(dt) {
      for (const material of ref?.animatedMaterials ?? []) material.update(dt);
    },
    // 着せ替えの画面などで、カメラが見る位置
    viewTarget() {
      if (!ref) return null;
      const { rig, height } = ref;
      const head = objectOf(ref).getWorldPosition(new THREE.Vector3());
      const baseY = head.y;
      head.y += height * 0.9;
      return { head, baseY, height, heading: objectOf(ref).rotation.y, partPosition: (part) => avatarPartPosition(rig, height, part) };
    },
    dispose() {
      latest++;
      discard(ref);
      ref = null;
      textures.retire();
      textures.release();
    }
  };
}
