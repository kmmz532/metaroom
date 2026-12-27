// VR（WebXR）のプラグイン。VR 中はカメラを rig の子にし、rig をプレイヤーの足もとに置く。
// 左スティックはフィルター input:move に足し、右スティックは30°ずつ look:rotate で回す。
// ボタンは command レジストリの操作を呼ぶ（既定: 右トリガーと右グリップで action、右 A で jump、右 B で back、左 X で menu、左 Y で interactNext）。
// ページの HTML（メニュー・ダイアログ・持ち物欄・案内）は目の前のパネルに出す。右手のレーザーで指し、右トリガーで押す。
// 円形のメニューは右スティックを倒した向きでも選べる。ダイアログは右スティックでスクロールする。
// 空中の表示面など、画面をクリックして使う3Dの物は、レーザーで指して右トリガーで押す。持っているペンやボールも右トリガーで使う。
// アバターの腕と持ち物は、コントローラーの位置に合わせる。
// アプリは描画ループを renderer.setAnimationLoop で回し、毎フレーム emit('frame', dt, camera) を呼ぶ。
// VR 中は isPresenting() が true になるので、アプリはカメラの制御を止める。
// プレイヤーがいれば、VR の間は1人称にし、体は頭の向きに合わせ、目の位置と重なる自分のアバターは腕だけを表示する。終えると元の視点に戻す
//
// options
//   renderer・camera・scene: three.js のもの（既定はアプリのもの）
//   follow(): { position, yaw } rig を置く位置（プレイヤーの足もと）と向き。既定はプレイヤーの位置と視線の向き
//   bindings: { ボタン: 操作 }（ボタンは leftTrigger・rightGrip・rightPrimary など）
//   snapAngle: 右スティックで1回に回す角度（ラジアン）
//   settings: 設定画面に VR の節を加えるか（既定 true。VR に対応していない環境では加えない）/ order: 節の並び順
import * as THREE from 'three';
import { createVr, isVrSupported } from '../../xr/vr.js';
import { createPageFrames } from '../../xr/page-frames.js';
import { createPagePanel } from '../../xr/page-panel.js';
import { createVrHands } from '../../xr/hands.js';
import { createVrLabels } from '../../xr/labels.js';
import { runCommand } from '../../input/controls.js';
import { registerStandardCommands } from '../../input/standard-commands.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };

export const DEFAULT_VR_BINDINGS = {
  rightTrigger: 'action',
  rightGrip: 'action',
  rightPrimary: 'jump',
  leftPrimary: 'menu',
  rightSecondary: 'back',
  leftSecondary: 'interactNext'
};

const STICK = 0.6; // スティックを倒したとみなす量
const SCROLL_SPEED = 900; // px/秒
const STEER_REPEAT = 0.1; // 円形のメニューを、倒した向きに合わせる間隔（秒）。数値の項目は、この間隔で1段ずつ変わる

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
    hooks: ['vr:change'],
    setup(context) {
      const t = context.t ?? ((key) => key);
      registerStandardCommands(context);
      const renderer = ownRenderer ?? context.render.renderer;
      const camera = ownCamera ?? context.render.camera;
      const scene = ownScene ?? context.render.scene;
      // 視線の向き yaw は +z から測る。カメラは -z を向くため、半回転する
      const player = ownFollow ? null : context.player;
      const rig = new THREE.Group();
      scene.add(rig);
      const page = createPagePanel({ rig, camera, renderer });
      const labels = createVrLabels({ scene });
      const frames = createPageFrames();
      const forward = new THREE.Vector3();
      // 頭を回した分は視線の向きに加え、体と移動の向きを頭に合わせる。rig の向きは、スティックなどで回した分だけ変わる
      let base = null;
      function place() {
        if (!player) {
          const { position, yaw } = ownFollow();
          rig.position.copy(position);
          rig.rotation.y = yaw;
        } else {
          const { view } = player;
          forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
          const head = Math.atan2(-forward.x, -forward.z);
          if (base === null) base = { yaw: view.state.yaw, turn: view.state.yaw + Math.PI, frames: 0 };
          else base.turn += view.state.yaw - base.yaw;
          // 頭の向きが届いた最初のフレームで、入る前に見ていた向きを正面にする
          if (base.frames < 2 && ++base.frames === 2) base.turn = view.state.yaw + Math.PI - head;
          if (base.frames === 2) {
            view.setYaw(base.turn + head - Math.PI);
            view.setPitch(-Math.asin(THREE.MathUtils.clamp(forward.y, -1, 1)));
          }
          base.yaw = view.state.yaw;
          rig.position.copy(player.group.position);
          rig.rotation.y = base.turn;
        }
        rig.updateMatrixWorld();
      }
      let viewBefore = null;
      function change(active) {
        const view = context.player?.view;
        base = null;
        document.documentElement.classList.toggle('is-vr', active);
        if (active) {
          frames.start();
          page.start();
          place(); // 最初のフレームから、プレイヤーの位置に置く
          viewBefore = view ? { mode: view.state.mode, pitch: view.state.pitch } : null;
          view?.setMode(1);
        } else {
          endPrimary();
          aimWorld(null);
          page.stop();
          labels.clear();
          frames.stop();
          hands.clear();
          if (viewBefore) {
            view.setMode(viewBefore.mode);
            view.setPitch(viewBefore.pitch);
          }
          viewBefore = null;
          pressed = {};
        }
        context.hooks.emit('vr:change', { active });
      }
      const api = createVr({ renderer, camera, rig, onChange: change });
      // VR の間は、カメラを VR が動かす（createPlayer はカメラを置かない）
      context.hooks.guard('camera:update', () => !api.isPresenting());
      const hands = createVrHands({ vr: api, rig, player });
      context.hooks.filter('player:pose-context', (value) => (api.isPresenting() ? { ...value, vrHands: hands.pose() } : value));
      // 操作する物は、右手で指している向きから選ぶ
      context.hooks.filter('action:direction', (value) => hands.direction() ?? value);
      context.hooks.on('player:render', () => {
        const root = context.player?.avatar.root;
        if (root && api.isPresenting()) root.visible = false;
      }, { active: () => api.isPresenting() });
      context.hooks.filter('label:place', (done, element, position, distance) => {
        if (done || !api.isPresenting()) return done;
        labels.place(element, position, distance);
        return true;
      });
      // 3D の物を、画面のクリックと同じフックで操作する
      let hovering = false;
      let primary = false;
      const body = () => player?.group.position;
      function aimWorld(ray) {
        if (!ray && !hovering) return;
        const at = ray && { x: 0, y: 0, ray };
        const state = context.hooks.applyFilters('input:hover', false, at, body());
        hovering = Boolean(ray);
        if (at && (state === 'press' || state === 'aim')) page.pointWorld(hands.ray(), at.distance ?? 3);
      }
      function endPrimary() {
        if (!primary) return;
        primary = false;
        context.hooks.emit('input:primary-end');
      }
      // 押せる物も、近くの操作もなければ、クリックとして知らせる（扉をノックするなど）
      function click(ray) {
        const event = { ray, button: 0, pointerType: 'mouse', altKey: false, target: renderer.domElement, clientX: 0, clientY: 0 };
        if (context.hooks.applyFilters('input:primary-start', false, event, body()) === true) return (primary = true);
        if (!player || player.interaction?.findSelection?.() || !context.hooks.check('player:swing')) return false;
        context.hooks.emit('player:swing-click', event);
        return true;
      }
      let pressed = {};
      let snapped = false;
      let repeat = 0;
      let move = { x: 0, y: 0 };
      const modalOpen = () => context.ui?.modal?.isOpen() ?? false;
      const menuOpen = () => context.menu?.state.open ?? false;
      // 円形のメニューを、スティックを倒した向きで選ぶ。数値の項目は左右で変える
      function steerMenu({ x, y }, dt) {
        if (Math.hypot(x, y) < STICK) {
          repeat = 0;
          return false;
        }
        repeat -= dt;
        if (repeat <= 0) {
          repeat = STEER_REPEAT;
          context.menu.steer(x, y);
        }
        return true;
      }
      context.hooks.on('frame', (dt) => {
        if (!api.isPresenting()) return;
        frames.run(performance.now());
        api.holdEyes();
        const state = api.controllers();
        const open = modalOpen() || menuOpen();
        move = open ? { x: 0, y: 0 } : state.move;
        const turning = Math.abs(state.look.x) > STICK;
        if (turning && !snapped && !open)
          context.hooks.emit('look:rotate', { dx: Math.sign(state.look.x) * snapAngle, dy: 0 });
        snapped = turning;
        place();
        hands.update();
        const steer = menuOpen() && steerMenu(state.look, dt);
        if (open && !steer && Math.abs(state.look.y) > 0.2) page.pointer.scroll(0, state.look.y * SCROLL_SPEED * dt);
        labels.update();
        const usable = page.update(dt, { open, ray: hands.ray(), steer });
        aimWorld(open || usable ? null : hands.worldRay());
        const down = (name) => state.buttons[name] && !pressed[name];
        let used = null;
        if (down('rightTrigger') && (usable || menuOpen())) {
          // メニューは、レーザーで指していなくても、選んでいる向きの項目を決定する
          if (usable && !steer) page.pointer.down();
          else context.menu.confirm();
          used = 'rightTrigger';
        } else if (down('rightTrigger') && !open && hands.worldRay() && click(hands.worldRay())) used = 'rightTrigger';
        else if (!state.buttons.rightTrigger) {
          if (page.pointer.pressing()) page.pointer.up();
          endPrimary();
        }
        for (const [name, id] of Object.entries(bindings))
          if (down(name) && name !== used && (!modalOpen() || id === 'back')) runCommand(context.registry('command'), id);
        pressed = state.buttons;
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
        page.dispose();
        labels.clear();
        frames.stop();
        scene.remove(rig);
      });
      return { ...api, rig, page, labels };
    }
  };
}
