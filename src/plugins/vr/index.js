// VR（WebXR）のプラグイン。VR 中はカメラを rig の子にし、rig をプレイヤーの足もとに置く。
// 左スティックはフィルター input:move に足し、右スティックは30°ずつ look:rotate で回す。
// ボタンは command レジストリの操作を呼ぶ（既定: 右トリガーで action、右 A で jump、左 X で menu）。
// アプリは描画ループを renderer.setAnimationLoop で回し、毎フレーム emit('frame', dt, camera) を呼ぶ。
// VR 中は isPresenting() が true になるので、アプリはカメラの制御を止める。
// プレイヤーがいれば、VR の間は1人称にし、目の位置と重なる自分のアバターを隠す。終えると元の視点に戻す
//
// options
//   renderer・camera・scene: three.js のもの（既定はアプリのもの）
//   follow(): { position, yaw } rig を置く位置（プレイヤーの足もと）と向き。既定はプレイヤーの位置と視線の向き
//   bindings: { ボタン: 操作 }（ボタンは leftTrigger・rightGrip・rightPrimary など）
//   snapAngle: 右スティックで1回に回す角度（ラジアン）
//   settings: 設定画面に VR の節を加えるか（既定 true。VR に対応していない環境では加えない）/ order: 節の並び順
import * as THREE from 'three';
import { createVr, isVrSupported } from '../../xr/vr.js';
import { runCommand } from '../../input/controls.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };

export const DEFAULT_VR_BINDINGS = {
  rightTrigger: 'action',
  rightPrimary: 'jump',
  leftPrimary: 'menu',
  rightSecondary: 'back'
};

export default function vr({
  renderer: ownRenderer,
  camera: ownCamera,
  scene: ownScene,
  follow: ownFollow,
  bindings = DEFAULT_VR_BINDINGS,
  snapAngle = Math.PI / 6,
  settings = true,
  order = 48
} = {}) {
  return {
    id: 'vr',
    lang,
    setup(context) {
      const t = context.t ?? ((key) => key);
      const renderer = ownRenderer ?? context.render.renderer;
      const camera = ownCamera ?? context.render.camera;
      const scene = ownScene ?? context.render.scene;
      // 視線の向き yaw は +z から測る。カメラは -z を向くため、半回転する
      const follow = ownFollow ?? (() => ({ position: context.player.group.position, yaw: context.player.view.state.yaw + Math.PI }));
      const rig = new THREE.Group();
      scene.add(rig);
      function place() {
        const { position, yaw } = follow();
        rig.position.copy(position);
        rig.rotation.y = yaw;
      }
      let viewBefore = null;
      function change(active) {
        const view = context.player?.view;
        if (active) {
          place(); // 最初のフレームから、プレイヤーの位置に置く
          viewBefore = view?.state.mode ?? null;
          view?.setMode(1);
        } else if (viewBefore !== null) {
          view?.setMode(viewBefore);
          viewBefore = null;
        }
        context.hooks.emit('vr:change', { active });
      }
      const api = createVr({ renderer, camera, rig, onChange: change });
      // VR の間は、カメラを VR が動かす（createPlayer はカメラを置かない）
      context.hooks.guard('camera:update', () => !api.isPresenting());
      // 腕を重ねて描く処理は、画面用のカメラに合わせている
      context.hooks.guard('view:arms', () => !api.isPresenting());
      context.hooks.on('player:render', () => {
        const root = context.player?.avatar.root;
        if (root && api.isPresenting()) root.visible = false;
      }, { active: () => api.isPresenting() });
      const previous = {};
      let snapped = false;
      let move = { x: 0, y: 0 };
      context.hooks.on('frame', () => {
        if (!api.isPresenting()) return;
        const state = api.controllers();
        move = state.move;
        if (Math.abs(state.look.x) > 0.6 && !snapped)
          context.hooks.emit('look:rotate', { dx: Math.sign(state.look.x) * snapAngle, dy: 0 });
        snapped = Math.abs(state.look.x) > 0.6;
        for (const [name, id] of Object.entries(bindings)) {
          if (state.buttons[name] && !previous[name]) runCommand(context.registry('command'), id);
          previous[name] = state.buttons[name];
        }
        place();
      }, { active: () => api.isPresenting() });
      context.hooks.filter('input:move', (value) =>
        api.isPresenting() ? { forward: value.forward - move.y, right: value.right + move.x } : value
      );
      async function toggle() {
        // 先に設定画面を閉じる（VR を終えたときに、部屋へ戻れるようにする）
        context.ui?.dialog?.closeDialog();
        try {
          await (api.isPresenting() ? api.exit() : api.enter());
        } catch (error) {
          console.warn('VR could not be started or ended', error);
          context.ui?.showToast?.(t('vr.failed'));
        }
      }
      let disposed = false;
      if (settings)
        void isVrSupported().then((supported) => {
          if (!supported || disposed) return;
          context.settings.addSection({
            id: 'vr',
            order,
            label: t('vr.settings'),
            icon: 'vr-cardboard',
            items: () => [
              {
                type: 'button',
                label: t('vr.mode'),
                button: t(api.isPresenting() ? 'vr.exit' : 'vr.enter'),
                run: toggle
              }
            ]
          });
        });
      context.onDispose(() => {
        disposed = true;
        void api.exit();
        scene.remove(rig);
      });
      return { ...api, rig };
    }
  };
}
