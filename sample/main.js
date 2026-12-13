// metaroom のサンプルの部屋。metaroom の部品だけで、歩ける部屋とプラグインを組み立てる
import 'metaroom/ui/style.css';
import './style.css';
import {
  buildControlsEditor,
  createActionPrompt,
  createActions,
  createPlayer,
  createRadialMenu,
  keyCapIcon,
  keyLabel,
  createMetaroom
} from 'metaroom';
import * as THREE from 'three';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { AVATAR_FILE_ACCEPT } from 'metaroom/avatar/avatar-loader.js';
import { VIEW } from 'metaroom/player/view-camera.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { bindFileDrop, bindFileInputs } from 'metaroom/ui/file-drop.js';
import { startEmote } from 'metaroom/avatar/pose.js';
import chat, { lang as chatLang } from 'metaroom/plugins/chat';
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import multiplayer, { lang as multiplayerLang } from 'metaroom/plugins/multiplayer';
import { AvatarController } from 'metaroom/avatar/avatar-controller.js';
import { registerPwa } from 'metaroom/pwa/register.js';
import { createAudio } from 'metaroom/audio.js';
import { footstepUrls } from './footsteps.js';
import lamp, { lang as lampLang } from './plugins/lamp/index.js';

// ---- 土台（言語・プラグインのホスト・描画・画面の枠・通知・ダイアログ・キー操作・設定画面。metaroom の createMetaroom） ----
const app = createMetaroom({
  title: 'metaroom sample',
  lang: [{ ja_jp, en_us }, lampLang, chatLang, emoteLang, multiplayerLang],
  background: 0x1f2937,
  keys: { load: () => loadPref('sample:keys', {}), save: (value) => savePref('sample:keys', value) }
});
const { t, frame, scene, camera, host, hooks, dialog, showToast, controls } = app;
const settings = app.settings;
const renderQuality = app.quality;
frame.helpCard.append(Object.assign(document.createElement('p'), { textContent: t('sample.help') }));
frame.toolbar.append(document.getElementById('toolbar-items').content.cloneNode(true));
frame.addButton({ area: 'toolbarEnd', id: 'btn-settings', icon: 'gear', label: t('sample.menu.settings') });
frame.addButton({ area: 'toolbarEnd', id: 'btn-help', label: t('sample.bar.help'), onClick: () => frame.toggleHelp() });
frame.addButton({ area: 'action', id: 'btn-action', className: 'hidden' });
frame.addButton({ area: 'view', id: 'btn-action-menu', label: `${t('sample.menu.title')} [R]` });
frame.addButton({ area: 'view', id: 'btn-photo', label: `${t('sample.bar.photo')} [P]` });
frame.addButton({ area: 'view', id: 'btn-view' });
for (const element of document.querySelectorAll('[data-t]')) element.textContent = t(element.dataset.t);
for (const element of document.querySelectorAll('[data-t-placeholder]'))
  element.placeholder = t(element.dataset.tPlaceholder);

// ---- 描画 ----
registerPwa({ name: 'metaroom-sample' });
scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.2));

// ---- 部屋（幅 8 m × 奥行き 8 m、天井 2.8 m） ----
const HALF = 4;
const CEILING = 2.8;
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(HALF * 2, HALF * 2),
  new THREE.MeshStandardMaterial({ color: 0x9ca3af })
);
floor.rotation.x = -Math.PI / 2;
// 壁の箱の底面と同じ高さだとちらつくため、床をわずかに上げる
floor.position.y = 0.002;
scene.add(floor);
const wallMaterial = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, side: THREE.BackSide });
const walls = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2, CEILING, HALF * 2), wallMaterial);
walls.position.y = CEILING / 2;
scene.add(walls);

// 当たり判定のある箱。topY を持つ箱には乗れる
const colliders = [];
function addBox({ x, z, w, d, h, color }) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color }));
  mesh.position.set(x, h / 2, z);
  scene.add(mesh);
  colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, topY: h });
  return mesh;
}
addBox({ x: 1.5, z: -1.5, w: 1.6, d: 0.8, h: 0.72, color: 0x92400e }); // 机
addBox({ x: -2, z: 1.5, w: 0.6, d: 0.6, h: 0.4, color: 0x2563eb }); // 乗れる箱
const sign = addBox({ x: -3, z: -3.5, w: 0.8, d: 0.1, h: 1.2, color: 0x065f46 }); // 看板
// 椅子（X キーで座る）。faceYaw は座ったときに向く方向（机のある -Z 向き）
const seats = [{ x: 1.5, wz: -0.75, seatY: 0.45, faceYaw: Math.PI }];
for (const seat of seats) {
  const chair = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x374151 });
  const seatMesh = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.06, 0.45), material);
  seatMesh.position.y = seat.seatY - 0.03;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.5, 0.05), material);
  back.position.set(0, seat.seatY + 0.25, 0.2);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, seat.seatY), material);
  leg.position.y = seat.seatY / 2;
  chair.add(seatMesh, back, leg);
  chair.position.set(seat.x, 0, seat.wz);
  chair.rotation.y = seat.faceYaw;
  scene.add(chair);
}

// ---- エモート（emotes プラグイン。メニューから選ぶ） ----
host.use(emotes());
const emoteRegistry = host.registries.of('emote');

// ---- プレイヤー（metaroom の createPlayer。アバター・移動・座る・視点・写真・Webカメラ追跡） ----
// アバターは VRM・GLB・FBX・MMD・ZIP・unitypackage・フォルダを読み込める
const SPAWN = new THREE.Vector3(0, 0, 2);
const avatarName = document.getElementById('avatar-name-label');
const resetAvatar = document.getElementById('btn-reset-avatar');
const clothButton = document.getElementById('btn-cloth');
// 足音（自分の足音と、マルチプレイの参加者の足音）
const audio = createAudio({ footsteps: footstepUrls(), volumeKey: 'sample:volume' });
const me = createPlayer(app, {
  spawn: SPAWN.toArray(),
  ceiling: CEILING,
  // 部屋の内側に収める。箱の当たり判定も使うため true を返す
  world: {
    clampToArea(pos, r) {
      pos.x = THREE.MathUtils.clamp(pos.x, -HALF + r, HALF - r);
      pos.z = THREE.MathUtils.clamp(pos.z, -HALF + r, HALF - r);
      return true;
    },
    colliders: () => colliders,
    supports: () => colliders
  },
  seats: () => seats,
  bounds: () => ({ minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF }),
  prefPrefix: 'sample:',
  blocked: () => menu.state.open || roomDialog.open || chatUi.overlay.isOpen(),
  avatar: {
    session: { dbName: 'metaroom-sample', cookieName: 'metaroom_sample_avatar' },
    onChange({ name, isDefault, hasClothVariants }) {
      avatarName.textContent = name;
      resetAvatar.classList.toggle('hidden', isDefault);
      clothButton.classList.toggle('hidden', !hasClothVariants);
    }
  },
  movement: { playFootstep: audio.playFootstep },
  pose: { footstep: audio.playFootstep },
  photo: { filePrefix: 'metaroom-sample' }
});
const { avatar, movement, sitState, sitting, photo, look, keyboard, bindings, gait, emote } = me;
const player = me.group;
const viewCamera = me.view;
avatarName.textContent = avatar.name;
const avatarInput = document.getElementById('avatar-input');
avatarInput.accept = AVATAR_FILE_ACCEPT;
resetAvatar.addEventListener('click', () => avatar.reset());
clothButton.addEventListener('click', () => avatar.cycleClothTexture());
bindFileInputs([avatarInput, document.getElementById('avatar-folder')], (files) => avatar.loadFiles(files));
bindFileDrop({ overlay: document.getElementById('drop-overlay'), onFiles: (files) => avatar.loadFiles(files) });
void avatar.restore();

// ---- プラグイン ----
host.use(lamp({ scene, position: new THREE.Vector3(2.8, 0, 2.8) }));
// プラグインが知らせる出来事は、フックで受け取る
hooks.on('lamp:change', (on) =>
  showToast(t('sample.lampChanged', { state: t(on ? 'sample.lampOn' : 'sample.lampOff') }))
);
// アプリからも、プラグインと同じ登録先に調べられる物を加えられる
host.registries.register('interactable', 'sign', {
  action: () => ({
    target: new THREE.Vector3(sign.position.x, 0, sign.position.z),
    reach: 1.4,
    verb: t('sample.sign.verb'),
    name: t('sample.sign.name'),
    run: () => {
      const text = document.createElement('p');
      text.textContent = t('sample.sign.body');
      dialog.openDialog('sign', t('sample.sign.title'), text);
    }
  })
});

// ---- チャット（chat プラグインの画面。送受信はマルチプレイが行う） ----
host.use(chat({ t, toolbar: document.querySelector('.toolbar') }));
const chatUi = host.plugins.get('chat');
// ---- マルチプレイ（multiplayer プラグイン。パネルとボタンはプラグインが作る） ----
host.use(
  multiplayer({
    scene,
    camera,
    player,
    avatar,
    idPrefix: 'metaroom-sample-',
    nameStorageKey: 'metaroom-sample:player-name',
    sharePreferenceKey: 'metaroom-sample:avatar-sharing:v1',
    toolbar: document.querySelector('.toolbar'),
    isSharedEmote: me.isSharedEmote,
    playFootstep: audio.playFootstep,
    createController: (ref) =>
      new AvatarController({
        root: ref.root,
        actor: ref.actor || ref.root,
        rig: ref.rig,
        height: ref.height,
        humanoid: ref.humanoid,
        resolveEmote: me.resolveEmote,
        applyPose: me.applyPose
      }),
    chat: { show: chatUi.overlay.show, bubble: chatUi.bubbles.show, removeBubble: chatUi.bubbles.remove },
    // 自分の姿勢（[sit, crouch, deep, prone, walk, run, sprint, phase]）と動作
    localState: () => ({
      pose: [
        sitState.blend,
        movement.state.crouchBlend,
        movement.state.deepCrouchBlend,
        movement.state.proneBlend,
        gait.state.walk,
        gait.state.run,
        gait.state.sprint,
        gait.state.cycle
      ],
      action: {
        steps: Math.floor((gait.state.cycle || 0) / Math.PI) >>> 0,
        id: emote.id,
        t: emote.id ? emote.t : 0,
        blend: emote.id ? 1 : 0,
        params: emote.params,
        look: Object.values(me.sharedLook()),
        floor: !!sitState.seat?.floor,
        tuck: movement.jumpTuck()
      }
    })
  })
);
const mp = host.plugins.get('multiplayer');
const roomDialog = {
  get open() {
    return mp.isPanelOpen();
  }
};

// ---- キー操作（調べる・メニュー・チャット。移動・姿勢・視点・写真は createPlayer が登録する） ----
const SAMPLE_KEYS = { interact: 'KeyE', menu: 'KeyR', chat: 'KeyT' };
for (const [id, key] of Object.entries(SAMPLE_KEYS))
  host.registries.register('keybind', id, { key, label: t(`sample.keys.${id}`), group: t('sample.settings.other') });
host.registries.register('command', 'interact', () => actions.run());
host.registries.register('command', 'menu', () => menu.toggle());
host.registries.register('command', 'chat', () => chatUi.overlay.open());

// ---- 設定（createPlayer の「表示」「アバター」に、画質とキー設定を加える） ----
host.settings.add({
  id: 'quality',
  order: 10,
  label: t('sample.settings.quality'),
  icon: 'display',
  items: () => [
    {
      type: 'select',
      label: t('sample.settings.quality'),
      options: {
        low: t('sample.settings.quality.low'),
        standard: t('sample.settings.quality.standard'),
        high: t('sample.settings.quality.high')
      },
      value: () => renderQuality.state.quality,
      set: (v) => renderQuality.set(v)
    }
  ]
});
host.settings.add({
  id: 'keys',
  order: 40,
  label: t('sample.settings.keys'),
  icon: 'keyboard',
  build: ({ onDialogClose }) => buildControlsEditor(controls, { onDialogClose, showToast, t })
});
document.getElementById('btn-settings').addEventListener('click', () => settings.open());
// ---- アクションメニュー（R） ----
// メニューのアイコン（Font Awesome の名前）
const SPEED_ICONS = [
  'person-walking',
  'person-walking',
  'person-walking-arrow-right',
  'person-running',
  'person-running'
];
const VIEW_ICONS = { [VIEW.FIRST]: 'eye', [VIEW.SECOND]: 'user', [VIEW.THIRD]: 'street-view' };
const menu = createRadialMenu({
  root: {
    label: t('sample.menu.title'),
    children: () => [
      {
        label: t('emotes.menu'),
        icon: 'hand',
        children: () =>
          emoteRegistry.entries().map(([id, def]) => ({
            label: def.label,
            icon: def.icon,
            active: emote.id === id,
            run: () => startEmote(emote, id, def)
          }))
      },
      {
        label: t('sample.menu.speed'),
        icon: 'person-running',
        children: () =>
          ['slow', 'walk', 'normal', 'fast', 'fastest'].map((name, i) => ({
            label: t('sample.menu.speed.' + name),
            icon: SPEED_ICONS[i],
            active: movement.state.speedLevel === i,
            run: () => movement.setSpeedLevel(i)
          }))
      },
      {
        label: t('lamp.name'),
        icon: 'lightbulb',
        run: () => host.registries.of('interactable').get('lamp')?.action().run()
      },
      {
        label: t('sample.menu.view'),
        icon: 'video',
        children: () =>
          [VIEW.FIRST, VIEW.SECOND, VIEW.THIRD].map((mode) => ({
            label: t(`sample.view.${mode}`),
            icon: VIEW_ICONS[mode],
            active: viewCamera.state.mode === mode,
            run: () => viewCamera.setMode(mode)
          }))
      },
      {
        label: t(sitState.active ? 'sample.menu.stand' : 'sample.menu.sit'),
        icon: 'chair',
        run: () => sitting.toggle()
      },
      { label: t('sample.menu.photo'), icon: 'camera', run: () => photo.toggle() },
      { label: t('sample.menu.settings'), icon: 'gear', dialog: true, run: () => settings.open() },
      { label: t('sample.menu.avatar'), icon: 'user-gear', dialog: true, run: () => avatarInput.click() },
      ...(avatar.hasSource(avatar.root)
        ? [{ label: t('sample.menu.avatarReset'), icon: 'rotate-left', run: () => avatar.reset() }]
        : []),
      ...(avatar.availableParts().length
        ? [
            {
              label: t('sample.menu.parts'),
              icon: 'hat-cowboy',
              children: () =>
                avatar.availableParts().map(({ index, label, visible }) => ({
                  label,
                  icon: visible ? 'eye' : 'eye-slash',
                  active: visible,
                  run: () => avatar.togglePart(index)
                }))
            }
          ]
        : []),
      { label: t('sample.menu.respawn'), icon: 'house', run: () => player.position.copy(SPAWN) },
      {
        label: t('sample.menu.help'),
        icon: 'circle-question',
        dialog: true,
        run: () => {
          const text = document.createElement('p');
          text.textContent = t('sample.help');
          dialog.openDialog('help', t('sample.menu.help'), text);
        }
      }
    ]
  },
  canOpen: () => !dialog.isDialogOpen() && !roomDialog.open && !chatUi.overlay.isOpen(),
  // 開いている間はポインターロックを外し、マウスで項目を選べるようにする。閉じたら元に戻す
  onOpen() {
    const locked = look.locked();
    if (locked) document.exitPointerLock();
    return locked;
  },
  onClose: (relock) => {
    if (relock) void look.requestLock();
  },
  isMovementKey: (code) => keyboard.isMovementKey(code),
  t
});
addEventListener('pointermove', (e) => menu.state.open && menu.moveCursor(e));
// 右下のバー（メニュー・写真・視点）。視点のボタンには現在の視点を出す
const viewButton = document.getElementById('btn-view');
const showView = () =>
  (viewButton.textContent = `${t('sample.menu.view')}：${t('sample.view.' + viewCamera.state.mode)}`);
document.getElementById('btn-action-menu').addEventListener('click', () => menu.toggle());
document.getElementById('btn-photo').addEventListener('click', () => photo.toggle());
viewButton.addEventListener('click', () => viewCamera.cycle());
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea') || dialog.isDialogOpen() || e.repeat) return;
  if (roomDialog.open || chatUi.overlay.isOpen()) return;
  // メニューを開いている間は、メニューの開閉だけを受け付ける。写真モード中は視点・姿勢を変えない
  const photoKeys = ['menu', 'chat', 'photo', 'brow'];
  if (e.code === 'Enter') {
    e.preventDefault();
    return chatUi.overlay.open();
  }
  controls.dispatch(e, (id) => (menu.state.open ? id === 'menu' : !photo.state.active || photoKeys.includes(id)));
});

// ---- 調べる ----
// 近くの操作は、登録先 interactable から metaroom が選ぶ
const actions = createActions({
  registries: host.registries,
  hooks,
  reach: 1.5,
  distanceTo: (target) => Math.hypot(target.x - player.position.x, target.z - player.position.z),
  canAct: () => !dialog.isDialogOpen(),
  onChange: createActionPrompt(document.getElementById('btn-action'), {
    icon: () => keyCapIcon(keyLabel(bindings.interact))
  })
});
document.getElementById('btn-action').addEventListener('click', () => actions.run());

// ---- 毎フレーム ----
// 移動・ポーズ・カメラ・描画は createPlayer の update が行う（描画するため true を返す）
let shownView = viewCamera.state.mode;
showView();
app.start((dt) => {
  actions.update();
  mp.update(dt);
  if (shownView !== viewCamera.state.mode) showView((shownView = viewCamera.state.mode));
  return me.update(dt);
});
