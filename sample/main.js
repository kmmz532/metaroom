// metaroom のサンプルの部屋。metaroom の部品だけで、歩ける部屋とプラグインを組み立てる
import {
  createDialog,
  createJoystick,
  createKeyBindings,
  createKeyboardInput,
  createMovement,
  createPluginHost,
  createRadialMenu,
  createToast,
  createTranslator,
  lang as coreLang,
  localeFromLanguage
} from 'metaroom';
import * as THREE from 'three';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { AVATAR_FILE_ACCEPT, createAvatarLoader } from 'metaroom/avatar/avatar-loader.js';
import { bindFileDrop, bindFileInputs } from 'metaroom/ui/file-drop.js';
import {
  advanceEmote,
  applyBodyPose,
  createEmoteState,
  createGait,
  headLookToward,
  keepAboveFloor,
  startEmote,
  updateAvatarHeadLook
} from 'metaroom/avatar/pose.js';
import chat, { lang as chatLang } from 'metaroom/plugins/chat';
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import { setupMultiplayer } from './multiplayer.js';
import lamp, { lang as lampLang } from './plugins/lamp/index.js';

// ---- 言語 ----
const translator = createTranslator(localeFromLanguage(navigator.language, ['ja_jp', 'en_us']));
const { t } = translator;
for (const table of [coreLang, { ja_jp, en_us }, lampLang, chatLang, emoteLang])
  for (const [name, entries] of Object.entries(table)) translator.add(name, entries);
document.documentElement.lang = translator.locale === 'en_us' ? 'en' : 'ja';
const helpText = document.getElementById('help');
helpText.textContent = t('sample.help');
document.getElementById('btn-help').addEventListener('click', () => helpText.classList.toggle('hidden'));
// 上部のバーは、マウスを画面の上端へ寄せている間だけ出す
const topBar = document.getElementById('top-bar');
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  document.body.classList.toggle('top-bar-visible', e.clientY <= 56 || topBar.matches(':hover'));
});
document.documentElement.addEventListener('pointerleave', () => document.body.classList.remove('top-bar-visible'));
for (const element of document.querySelectorAll('[data-t]')) element.textContent = t(element.dataset.t);
for (const element of document.querySelectorAll('[data-t-placeholder]')) element.placeholder = t(element.dataset.tPlaceholder);

// ---- 描画 ----
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1f2937);
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 100);
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.2));

// ---- 部屋（幅 8 m × 奥行き 8 m、天井 2.8 m） ----
const HALF = 4;
const CEILING = 2.8;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, HALF * 2), new THREE.MeshStandardMaterial({ color: 0x9ca3af }));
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

// ---- プレイヤー ----
const RADIUS = 0.25;
const player = new THREE.Group();
player.position.set(0, 0, 2);
scene.add(player);

// ---- アバター（metaroom の createAvatarLoader。VRM・GLB・FBX・MMD・ZIP・unitypackage・フォルダを読み込める） ----
const avatarName = document.getElementById('avatar-name');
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
const showToast = createToast(document.getElementById('toast'));
const host = createPluginHost({ t });
const { hooks } = host;
const dialog = createDialog({ t, hooks });
host.use(lamp({ scene, position: new THREE.Vector3(2.8, 0, 2.8) }));
// プラグインが知らせる出来事は、フックで受け取る
hooks.on('lamp:change', (on) => showToast(t('sample.lampChanged', { state: t(on ? 'sample.lampOn' : 'sample.lampOff') })));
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
function updateAvatarPose(dt, moving) {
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
    local: true
  };
  if (rig) {
    applyBodyPose(gait.state.cycle, gait.state.walk, gait.state.run, gait.state.sprint, 0, dt, context);
    // 首はカメラの方へ向ける（エモート中と伏せているときは正面）
    const look = emote.id || movement.state.proneBlend > 0 ? { yaw: 0, pitch: 0 } : headLookToward(rig, player, camera.position);
    updateAvatarHeadLook(headLook, look, dt, context);
  }
  avatar.vrm?.update(dt);
  if (movement.state.proneBlend > 0 && avatar.root) keepAboveFloor(avatar.root, player);
}
const chatUi = host.plugins.get('chat');

// ---- マルチプレイ ----
const byId = (id) => document.getElementById(id);
const roomDialog = byId('room');
byId('btn-room').addEventListener('click', () => roomDialog.showModal());
const updateMultiplayer = setupMultiplayer({
  scene,
  player,
  host,
  t,
  showToast,
  elements: {
    code: byId('room-code'),
    status: byId('room-status'),
    count: byId('room-count'),
    create: byId('room-create'),
    join: byId('room-join'),
    leave: byId('room-leave'),
    copy: byId('room-copy')
  },
  chat: chatUi
});

// ---- 入力 ----
const { bindings } = createKeyBindings({
  defaults: { forward: 'KeyW', backward: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', sneak: 'KeyC', sprint: 'Shift', interact: 'KeyE' }
});
const keyboard = createKeyboardInput({ bindings, canPress: () => !dialog.isDialogOpen() && !roomDialog.open && !chatUi.overlay.isOpen() });
const joystick = createJoystick(document.getElementById('joystick'), document.getElementById('joystick-knob'));

// 視点（3人称）。ドラッグで回す
const view = { yaw: Math.PI, pitch: 0.25 };
let dragging = null;
renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = { x: e.clientX, y: e.clientY };
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  view.yaw -= (e.clientX - dragging.x) * 0.005;
  view.pitch = THREE.MathUtils.clamp(view.pitch + (e.clientY - dragging.y) * 0.005, -0.4, 1.2);
  dragging = { x: e.clientX, y: e.clientY };
});
for (const type of ['pointerup', 'pointercancel']) renderer.domElement.addEventListener(type, () => (dragging = null));

// ---- 移動 ----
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
  view: { firstPerson: () => false, secondPerson: () => false, yaw: () => view.yaw + Math.PI },
  input: {
    sprintHeld: () => keyboard.state.sprintHeld || keyboard.bindingHeld('sprint'),
    setSprintHeld: (on) => (keyboard.state.sprintHeld = on),
    sneakHeld: () => keyboard.bindingHeld('sneak'),
    showCrouch() {},
    showProne() {}
  },
  sitting: { state: { active: false, phase: 'none' }, standUp() {} },
  canChangePosture: () => true,
  canLieDown: () => true,
  advanceGait: (dt, speed) => gait.advance(dt, speed),
  playFootstep() {},
  showToast,
  t,
  hooks,
  controllers: host.registries.of('movement')
});
// ---- アクションメニュー（R） ----
const SPAWN = new THREE.Vector3(0, 0, 2);
const menu = createRadialMenu({
  root: {
    label: t('sample.menu.title'),
    children: () => [
      {
        label: t('emotes.menu'),
        children: () =>
          emoteRegistry.entries().map(([id, def]) => ({ label: def.label, active: emote.id === id, run: () => startEmote(emote, id, def) }))
      },
      {
        label: t('sample.menu.speed'),
        children: () =>
          ['slow', 'walk', 'normal', 'fast', 'fastest'].map((name, i) => ({
            label: t('sample.menu.speed.' + name),
            active: movement.state.speedLevel === i,
            run: () => movement.setSpeedLevel(i)
          }))
      },
      {
        label: t('lamp.name'),
        run: () => host.registries.of('interactable').get('lamp')?.action().run()
      },
      { label: t('sample.menu.avatar'), dialog: true, run: () => avatarInput.click() },
      ...(avatar.hasSource(avatar.root) ? [{ label: t('sample.menu.avatarReset'), run: () => avatar.reset() }] : []),
      ...(avatar.availableParts().length
        ? [
            {
              label: t('sample.menu.parts'),
              children: () =>
                avatar.availableParts().map(({ index, label, visible }) => ({ label, active: visible, run: () => avatar.togglePart(index) }))
            }
          ]
        : []),
      { label: t('sample.menu.respawn'), run: () => player.position.copy(SPAWN) },
      {
        label: t('sample.menu.help'),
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
  t
});
addEventListener('pointermove', (e) => menu.state.open && menu.moveCursor(e));
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea') || dialog.isDialogOpen() || e.repeat) return;
  if (roomDialog.open || chatUi.overlay.isOpen()) return;
  if (e.code === 'KeyR') return menu.toggle();
  if (e.code === 'KeyT' || e.code === 'Enter') {
    e.preventDefault();
    return chatUi.overlay.open();
  }
  if (menu.state.open) return;
  if (e.code === bindings.jump) movement.startJump();
  if (e.code === 'KeyZ') movement.toggleProne();
  if (e.code === bindings.interact) currentAction?.run();
});

// ---- 調べる ----
const prompt = document.getElementById('prompt');
let currentAction = null;
function findAction() {
  let best = null;
  for (const entry of host.registries.of('interactable').values()) {
    const action = entry.action();
    if (!action || action.available?.() === false) continue;
    const distance = Math.hypot(action.target.x - player.position.x, action.target.z - player.position.z);
    if (distance <= (action.reach ?? 1.5) && (!best || distance < best.distance)) best = { ...action, distance };
  }
  return best;
}

// ---- 毎フレーム ----
const clock = new THREE.Clock();
const cameraTarget = new THREE.Vector3();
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
  const moving = movement.updatePlayerMovement(dt, { forward, right });

  currentAction = dialog.isDialogOpen() ? null : findAction();
  prompt.hidden = !currentAction;
  if (currentAction) prompt.textContent = t('sample.prompt', { verb: currentAction.verb, name: currentAction.name });

  hooks.emit('frame', dt, camera);
  updateMultiplayer(dt);
  updateAvatarPose(dt, moving);
  cameraTarget.set(player.position.x, player.position.y + 1.3, player.position.z);
  const distance = 3.2;
  camera.position.set(
    cameraTarget.x + Math.sin(view.yaw) * Math.cos(view.pitch) * distance,
    cameraTarget.y + Math.sin(view.pitch) * distance,
    cameraTarget.z + Math.cos(view.yaw) * Math.cos(view.pitch) * distance
  );
  camera.lookAt(cameraTarget);
  renderer.render(scene, camera);
});
