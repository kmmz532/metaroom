// VR（WebXR）のプラグイン。VR 中はカメラを rig の子にし、rig をプレイヤーの足もとに置く。
// 左スティックはフィルター input:move に足し、右スティックは30°ずつ look:rotate で回す。
// ボタンは command レジストリの操作を呼ぶ（既定: 右トリガーで action、右 A で jump、左 X で menu）。
// アプリは描画ループを renderer.setAnimationLoop で回し、毎フレーム emit('frame', dt, camera) を呼ぶ。
// VR 中は isPresenting() が true になるので、アプリはカメラの制御を止める
//
// options
//   renderer・camera・scene: three.js のもの
//   follow(): { position, yaw } rig を置く位置（プレイヤーの足もと）と向き
//   bindings: { ボタン: 操作 }（ボタンは leftTrigger・rightGrip・rightPrimary など）
//   snapAngle: 右スティックで1回に回す角度（ラジアン）
//   button: VR に入るボタンを置く要素（false で置かない）
import * as THREE from 'three';
import { createVr, createVrButton } from '../../xr/vr.js';
import { runCommand } from '../gamepad/index.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

export const DEFAULT_VR_BINDINGS = {
  rightTrigger: 'action',
  rightPrimary: 'jump',
  leftPrimary: 'menu',
  rightSecondary: 'back'
};

export default function vr({
  renderer,
  camera,
  scene,
  follow,
  bindings = DEFAULT_VR_BINDINGS,
  snapAngle = Math.PI / 6,
  button = globalThis.document?.body
} = {}) {
  return {
    id: 'vr',
    setup(context) {
      const t = context.t ?? ((key) => key);
      const rig = new THREE.Group();
      scene.add(rig);
      const api = createVr({ renderer, camera, rig, onChange: (active) => context.emit('vr:change', { active }) });
      // VR の間は、カメラを VR が動かす（createPlayer はカメラを置かない）
      context.hooks.guard('camera:update', () => !api.isPresenting());
      const previous = {};
      let snapped = false;
      let move = { x: 0, y: 0 };
      context.on('frame', () => {
        if (!api.isPresenting()) return;
        const state = api.controllers();
        move = state.move;
        if (Math.abs(state.look.x) > 0.6 && !snapped)
          context.emit('look:rotate', { dx: Math.sign(state.look.x) * snapAngle, dy: 0 });
        snapped = Math.abs(state.look.x) > 0.6;
        for (const [name, id] of Object.entries(bindings)) {
          if (state.buttons[name] && !previous[name]) runCommand(context, id);
          previous[name] = state.buttons[name];
        }
        const { position, yaw } = follow();
        rig.position.copy(position);
        rig.rotation.y = yaw;
      });
      context.hooks.filter('input:move', (value) =>
        api.isPresenting() ? { forward: value.forward - move.y, right: value.right + move.x } : value
      );
      let disposed = false;
      let enterButton = null;
      if (button)
        void createVrButton(api, { container: button, label: t('vr.enter'), exitLabel: t('vr.exit') }).then(
          (created) => {
            enterButton = created;
            if (disposed) enterButton?.remove();
          }
        );
      context.onDispose(() => {
        disposed = true;
        void api.exit();
        enterButton?.remove();
        scene.remove(rig);
      });
      return { ...api, rig };
    }
  };
}
