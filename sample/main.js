// metaroom のサンプルの部屋。metaroom の部品だけで、歩ける部屋とプラグインを組み立てる
import 'metaroom/ui/style.css';
import './style.css';
import {
  buildKeyBindingEditor,
  createActionPrompt,
  createActions,
  createDialog,
  createFrame,
  createJoystick,
  createKeyBindings,
  createKeyboardInput,
  createMovement,
  createPluginHost,
  createRadialMenu,
  createSettings,
  createToast,
  createTranslator,
  keyCapIcon,
  keyLabel,
  bindableKey,
  lang as coreLang,
  localeFromLanguage
} from 'metaroom';
import * as THREE from 'three';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { AVATAR_FILE_ACCEPT, createAvatarLoader } from 'metaroom/avatar/avatar-loader.js';
import { createFaceTracking } from 'metaroom/avatar/face-tracking.js';
import { createFirstPersonArms } from 'metaroom/avatar/first-person.js';
import {
  getAutoBlinkEnabled,
  setFaceTrackingWeights,
  toggleAutoBlink
} from '@metaroom/avatar/avatar-expression-state.js';
import { createPhotoMode } from 'metaroom/player/photo.js';
import { createSitState, createSitting } from 'metaroom/player/sitting.js';
import { VIEW, createViewCamera } from 'metaroom/player/view-camera.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { bindFileDrop, bindFileInputs } from 'metaroom/ui/file-drop.js';
import {
  advanceEmote,
  applyBodyPose,
  createEmoteState,
  createGait,
  createTrackedHands,
  clampHeadLook,
  headLookToward,
  setTrackedHands,
  keepAboveFloor,
  startEmote,
  updateAvatarHeadLook
} from 'metaroom/avatar/pose.js';
import chat, { lang as chatLang } from 'metaroom/plugins/chat';
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import multiplayer, { lang as multiplayerLang } from 'metaroom/plugins/multiplayer';
import { AvatarController } from 'metaroom/avatar/avatar-controller.js';
import { createLookInput, createTouchUi } from 'metaroom/input/look.js';
import { updateBrowOverlays } from 'metaroom/avatar/brow-overlay.js';
import { createRenderQuality } from 'metaroom/render-quality.js';
import { registerPwa } from 'metaroom/pwa/register.js';
import lamp, { lang as lampLang } from './plugins/lamp/index.js';

// ---- 言語 ----
const translator = createTranslator(localeFromLanguage(navigator.language, ['ja_jp', 'en_us']));
const { t } = translator;
for (const table of [coreLang, { ja_jp, en_us }, lampLang, chatLang, emoteLang, multiplayerLang])
  for (const [name, entries] of Object.entries(table)) translator.add(name, entries);
document.documentElement.lang = translator.locale === 'en_us' ? 'en' : 'ja';
// ---- 画面の枠（上部のバー・通知・操作ガイド・右下のボタン列） ----
const frame = createFrame({
  title: 'metaroom sample',
  help: Object.assign(document.createElement('p'), { textContent: t('sample.help') })
});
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
const renderer = new THREE.WebGLRenderer({ antialias: true });
const renderQuality = createRenderQuality(renderer);
registerPwa({ name: 'metaroom-sample' });
document.getElementById('canvas-container').append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1f2937);
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 100);
renderer.setSize(innerWidth, innerHeight);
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

// ---- プレイヤー ----
const RADIUS = 0.25;
const player = new THREE.Group();
player.position.set(0, 0, 2);
scene.add(player);

// ---- アバター（metaroom の createAvatarLoader。VRM・GLB・FBX・MMD・ZIP・unitypackage・フォルダを読み込める） ----
const avatarName = document.getElementById('avatar-name-label');
const resetAvatar = document.getElementById('btn-reset-avatar');
const clothButton = document.getElementById('btn-cloth');
const avatar = createAvatarLoader({
  scene,
  camera,
  renderer,
  parent: player,
  t,
  showToast: (message) => showToast(message),
  session: { dbName: 'metaroom-sample', cookieName: 'metaroom_sample_avatar' },
  onChange({ name, isDefault, hasClothVariants }) {
    avatarName.textContent = name;
    resetAvatar.classList.toggle('hidden', isDefault);
    clothButton.classList.toggle('hidden', !hasClothVariants);
  }
});
avatarName.textContent = avatar.name;
const avatarInput = document.getElementById('avatar-input');
avatarInput.accept = AVATAR_FILE_ACCEPT;
resetAvatar.addEventListener('click', () => avatar.reset());
clothButton.addEventListener('click', () => avatar.cycleClothTexture());
bindFileInputs([avatarInput, document.getElementById('avatar-folder')], (files) => avatar.loadFiles(files));
bindFileDrop({ overlay: document.getElementById('drop-overlay'), onFiles: (files) => avatar.loadFiles(files) });
void avatar.restore();

// ---- UI とプラグイン ----
const showToast = createToast(document.getElementById('toast-box'));
const host = createPluginHost({ t });
const { hooks } = host;
const dialog = createDialog({ t, hooks });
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

// ---- アバターの動き（metaroom の avatar/pose.js。歩行・しゃがむ・伏せる・エモート・首の向き） ----
host.use(emotes());
const emoteRegistry = host.registries.of('emote');
const emote = createEmoteState();
const gait = createGait();
const headLook = { yaw: 0, pitch: 0 };
const trackedHands = createTrackedHands();
let trackedHead = null;
const shownHands = [];
function updateAvatarPose(dt, moving) {
  shownHands.length = 0;
  gait.blend(dt, moving, moving ? gait.state.speed : 0);
  advanceEmote(emote, dt);
  const rig = avatar.bones || (avatar.vrm ? null : avatar.defaultParts);
  const context = {
    root: avatar.root,
    actor: player,
    rig,
    emote,
    crouch: movement.state.crouchBlend,
    deep: movement.state.deepCrouchBlend,
    prone: movement.state.proneBlend,
    tuck: movement.jumpTuck(),
    hipY: rig?.hipY ?? 0.8,
    height: avatar.height,
    floor: !!sitState.seat?.floor,
    hands: trackedHands,
    hideTrackedHands: firstPerson(),
    shownHands,
    local: true
  };
  if (rig) {
    applyBodyPose(gait.state.cycle, gait.state.walk, gait.state.run, gait.state.sprint, sitState.blend, dt, context);
    // 首はカメラの方へ向ける。Webカメラで追跡しているときはその向き（1人称・エモート中・伏せているときは正面）
    const still = firstPerson() || emote.id || movement.state.proneBlend > 0;
    const look = still
      ? { yaw: 0, pitch: 0 }
      : trackedHead
        ? clampHeadLook(trackedHead.yaw, trackedHead.pitch)
        : headLookToward(rig, player, camera.position);
    updateAvatarHeadLook(headLook, look, dt, context);
  }
  avatar.vrm?.update(dt);
  if (movement.state.proneBlend > 0 && avatar.root) keepAboveFloor(avatar.root, player);
}
const chatUi = host.plugins.get('chat');

// ---- マルチプレイ（multiplayer プラグイン。パネルとボタンはプラグインが作る） ----
const resolveEmote = (id) => (typeof id === 'string' ? emoteRegistry.get(id) : null);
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
    isSharedEmote: (id) => emoteRegistry.has(id),
    createController: (ref) =>
      new AvatarController({
        root: ref.root,
        actor: ref.actor || ref.root,
        rig: ref.rig,
        height: ref.height,
        humanoid: ref.humanoid,
        resolveEmote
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
        look: [headLook.yaw, headLook.pitch],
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

// ---- 入力 ----
const DEFAULT_KEYS = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  sneak: 'KeyC',
  sprint: 'Shift',
  interact: 'KeyE'
};
const keyBindings = createKeyBindings({
  defaults: DEFAULT_KEYS,
  load: () => loadPref('sample:keys', {}),
  save: (value) => savePref('sample:keys', value)
});
const { bindings } = keyBindings;
const keyboard = createKeyboardInput({
  bindings,
  canPress: () => !dialog.isDialogOpen() && !roomDialog.open && !chatUi.overlay.isOpen()
});
const joystick = createJoystick(document.getElementById('joystick-base'), document.getElementById('joystick-knob'));

// ---- 視点（V で 1人称 → 2人称 → 3人称。ドラッグで回し、ホイールでズーム） ----
const viewCamera = createViewCamera({ camera, actor: player, ceiling: CEILING });
const firstPerson = () => viewCamera.state.mode === VIEW.FIRST;
// 透け眉（前髪越しに眉毛を見せる）。既定はオフで、設定画面か B キーで切り替える
let browOverlay = loadPref('sample:brow-overlay', false);
function toggleBrowOverlay() {
  savePref('sample:brow-overlay', (browOverlay = !browOverlay));
  showToast(t(browOverlay ? 'sample.brow.on' : 'sample.brow.off'));
}
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  viewCamera.updateFov();
});
// 視点の操作（クリックでポインターロック。タッチや対応しない端末ではドラッグ）
const look = createLookInput({
  canvas: renderer.domElement,
  rotate: (dx, dy) => {
    viewCamera.setYaw(viewCamera.state.yaw - dx);
    viewCamera.setPitch(viewCamera.state.pitch + dy);
  },
  blocked: () => menu.state.open || dialog.isDialogOpen() || roomDialog.open || chatUi.overlay.isOpen()
});
const touchUi = createTouchUi();
renderer.domElement.addEventListener('wheel', (e) => viewCamera.zoom(Math.exp(e.deltaY * 0.0012)), { passive: true });
// 1人称では腕だけを表示する（設定で切り替え）
const renderArms = createFirstPersonArms(avatar);
let showArms = loadPref('sample:first-person-hands', true);

// ---- 移動 ----
const sitState = createSitState();
const movement = createMovement({
  player,
  radius: RADIUS,
  world: {
    // 部屋の内側に収める。箱の当たり判定も使うため true を返す
    clampToArea(pos, r) {
      pos.x = THREE.MathUtils.clamp(pos.x, -HALF + r, HALF - r);
      pos.z = THREE.MathUtils.clamp(pos.z, -HALF + r, HALF - r);
      return true;
    },
    colliders: () => colliders,
    supports: () => colliders,
    ceiling: CEILING
  },
  avatarHeight: () => avatar.height,
  view: { firstPerson, secondPerson: () => viewCamera.state.mode === VIEW.SECOND, yaw: () => viewCamera.state.yaw },
  input: {
    sprintHeld: () => keyboard.state.sprintHeld || keyboard.bindingHeld('sprint'),
    setSprintHeld: (on) => (keyboard.state.sprintHeld = on),
    sneakHeld: () => keyboard.bindingHeld('sneak'),
    showCrouch() {},
    showProne() {}
  },
  sitting: { state: sitState, standUp: () => sitting.standUp() },
  canChangePosture: () => true,
  canLieDown: () => true,
  advanceGait: (dt, speed) => gait.advance(dt, speed),
  playFootstep() {},
  showToast,
  t,
  hooks,
  controllers: host.registries.of('movement')
});
// ---- 座る（X: 近くに椅子があればそこへ、なければ床に座る） ----
const sitting = createSitting({
  state: sitState,
  actor: player,
  seats: () => seats,
  hipY: () => (avatar.bones || avatar.defaultParts)?.hipY ?? avatar.height * 0.5,
  movement: {
    jumping: () => movement.jump.active,
    isProne: () => movement.isProne(),
    leaveProne: () => movement.leaveProne(),
    resolveCollisions: (pos) => movement.resolveCollisions(pos),
    advanceGait: (dt, speed) => gait.advance(dt, speed)
  },
  showToast,
  t
});

// ---- 写真モード（P） ----
const photo = createPhotoMode({
  t,
  showToast,
  canvas: renderer.domElement,
  render: () => renderer.render(scene, camera),
  actor: player,
  yaw: () => viewCamera.state.yaw,
  mirrored: () => viewCamera.state.mode === VIEW.SECOND,
  bounds: () => ({ minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF }),
  filePrefix: 'metaroom-sample'
});

// ---- Webカメラの顔・手の追跡（設定で開始） ----
const faceTracking = createFaceTracking({
  t,
  showToast,
  onExpressions: setFaceTrackingWeights,
  onHeadPose: (pose) => (trackedHead = pose),
  onHands: (hands) => setTrackedHands(trackedHands, hands),
  mirrored: () => viewCamera.state.mode === VIEW.THIRD
});

// ---- 設定 ----
const KEY_LABELS = Object.fromEntries(
  ['forward', 'backward', 'left', 'right', 'jump', 'sneak', 'sprint', 'interact'].map((action) => [
    action,
    t(`sample.keys.${action}`)
  ])
);
const settings = createSettings({
  sections: () => [
    {
      id: 'view',
      label: t('sample.settings.view'),
      items: [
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
        },
        {
          type: 'range',
          label: t('sample.settings.fov'),
          min: 50,
          max: 90,
          step: 1,
          value: viewCamera.firstPersonFov,
          set: (v) => viewCamera.setFirstPersonFov(Number(v)),
          format: (v) => `${v}°`
        },
        {
          type: 'toggle',
          label: t('sample.settings.hands'),
          value: () => showArms,
          set: (on) => savePref('sample:first-person-hands', (showArms = on))
        },
        {
          type: 'range',
          label: t('sample.settings.sensitivity'),
          min: 0.2,
          max: 3,
          step: 0.1,
          value: () => look.state.sensitivity,
          set: (v) => look.setSensitivity(v),
          format: (v) => `×${v.toFixed(1)}`
        },
        {
          type: 'toggle',
          label: t('sample.settings.invertY'),
          value: () => look.state.invertY,
          set: () => look.toggleInvertY()
        },
        {
          type: 'select',
          label: t('sample.settings.touchUi'),
          options: {
            auto: t('sample.settings.touchUi.auto'),
            on: t('sample.settings.touchUi.on'),
            off: t('sample.settings.touchUi.off')
          },
          value: () => touchUi.state.mode,
          set: (mode) => touchUi.setMode(mode)
        }
      ]
    },
    {
      id: 'avatar',
      label: t('sample.settings.avatar'),
      items: [
        { type: 'toggle', label: t('sample.settings.blink'), value: getAutoBlinkEnabled, set: () => toggleAutoBlink() },
        { type: 'toggle', label: t('sample.settings.brow'), value: () => browOverlay, set: toggleBrowOverlay },
        {
          type: 'toggle',
          label: t('sample.settings.webcam'),
          note: t('sample.settings.webcamNote'),
          value: faceTracking.enabled,
          set: () => faceTracking.toggle()
        }
      ]
    },
    {
      id: 'keys',
      label: t('sample.settings.keys'),
      build: ({ onDialogClose }) =>
        buildKeyBindingEditor({
          keyBindings,
          defaults: DEFAULT_KEYS,
          groups: [[t('sample.settings.keys'), Object.keys(KEY_LABELS)]],
          labels: KEY_LABELS,
          keyLabel,
          bindableKey,
          onDialogClose,
          showToast,
          t
        })
    }
  ],
  openDialog: dialog.openDialog,
  onDialogClose: dialog.onDialogClose,
  t
});
document.getElementById('btn-settings').addEventListener('click', () => settings.open());
// ---- アクションメニュー（R） ----
const SPAWN = new THREE.Vector3(0, 0, 2);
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
          emoteRegistry
            .entries()
            .map(([id, def]) => ({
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
                avatar
                  .availableParts()
                  .map(({ index, label, visible }) => ({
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
let shownView = viewCamera.state.mode;
showView();
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea') || dialog.isDialogOpen() || e.repeat) return;
  if (roomDialog.open || chatUi.overlay.isOpen()) return;
  if (e.code === 'KeyR') return menu.toggle();
  if (e.code === 'KeyT' || e.code === 'Enter') {
    e.preventDefault();
    return chatUi.overlay.open();
  }
  if (menu.state.open) return;
  if (e.code === 'KeyP') return photo.toggle();
  if (e.code === 'KeyB') return toggleBrowOverlay();
  if (photo.state.active) return;
  if (e.code === 'KeyV') viewCamera.cycle();
  if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') viewCamera.setMode(Number(e.code.at(-1)));
  if (e.code === 'KeyX') sitting.toggle();
  if (e.code === bindings.jump) movement.startJump();
  if (e.code === 'KeyZ') movement.toggleProne();
  if (e.code === bindings.interact) actions.run();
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
const clock = new THREE.Clock();
const eye = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  let forward = 0;
  let right = 0;
  if (!dialog.isDialogOpen()) {
    forward = Number(keyboard.movementKeyHeld('forward')) - Number(keyboard.movementKeyHeld('backward'));
    right = Number(keyboard.movementKeyHeld('right')) - Number(keyboard.movementKeyHeld('left'));
    forward -= joystick.vector.y;
    right += joystick.vector.x;
  }
  movement.updateCrouchJump(dt);
  // 写真モードでは、移動キーでカメラを動かす（Space・C で上下）
  let moving = false;
  if (photo.state.active && !photo.state.movesAvatar) {
    photo.move(forward, right, dt);
    photo.lift(Number(keyboard.bindingHeld('jump')) - Number(keyboard.bindingHeld('sneak')), dt, -1, 1.2);
  } else moving = movement.updatePlayerMovement(dt, { forward, right });
  const walkingToSeat = sitting.update(dt, moving);
  moving = sitState.active ? walkingToSeat : moving && !movement.jump.active;

  actions.update();

  hooks.emit('frame', dt, camera);
  mp.update(dt);
  updateAvatarPose(dt, moving);
  // 目の高さ（しゃがむ・伏せると下がる）から、視点ごとにカメラを置く
  if (avatar.root) avatar.root.visible = !firstPerson();
  const proneAmt = THREE.MathUtils.smoothstep(movement.state.proneBlend, 0, 1);
  const crouchDrop = avatar.root ? Math.min(0, avatar.root.position.y) : 0;
  const eyeY = THREE.MathUtils.lerp(avatar.height * 0.9 + crouchDrop, 0.26, proneAmt);
  eye.set(
    player.position.x + photo.state.shift.x,
    player.position.y + eyeY + photo.state.lift,
    player.position.z + photo.state.shift.z
  );
  updateBrowOverlays(avatar.browOverlays, { camera, actor: player, enabled: browOverlay, firstPerson: firstPerson() });
  if (shownView !== viewCamera.state.mode) showView((shownView = viewCamera.state.mode));
  viewCamera.update({
    head: eye,
    baseY: player.position.y + photo.state.lift,
    height: avatar.height,
    clamp: (pos) => {
      pos.x = THREE.MathUtils.clamp(pos.x, -HALF + 0.1, HALF - 0.1);
      pos.z = THREE.MathUtils.clamp(pos.z, -HALF + 0.1, HALF - 0.1);
      pos.y = THREE.MathUtils.clamp(pos.y, 0.1, CEILING - 0.1);
    }
  });
  if (firstPerson() && showArms) renderArms(() => renderer.render(scene, camera), shownHands);
  else renderer.render(scene, camera);
});
