// metaroom のサンプルの部屋。metaroom の部品だけで、歩ける部屋とプラグインを組み立てる
import 'metaroom/ui/style.css';
import './style.css';
import { createPlayer, createMetaroom } from 'metaroom';
import * as THREE from 'three';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { AVATAR_FILE_ACCEPT } from 'metaroom/avatar/avatar-loader.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { bindFileDrop, bindFileInputs } from 'metaroom/ui/file-drop.js';
import chat, { lang as chatLang } from 'metaroom/plugins/chat';
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import emoteCustomize, { lang as emoteCustomizeLang } from 'metaroom/plugins/emote-customize';
import expressionCustomize, { lang as expressionCustomizeLang } from 'metaroom/plugins/expression-customize';
import multiplayer, { lang as multiplayerLang } from 'metaroom/plugins/multiplayer';
import { AvatarController } from 'metaroom/avatar/avatar-controller.js';
import { registerPwa } from 'metaroom/pwa/register.js';
import assets, { shaders } from 'virtual:metaroom-assets';
import audio from 'metaroom/plugins/audio';
import lamp, { lang as lampLang } from './plugins/lamp/index.js';
import portal from 'metaroom/plugins/portal';
import portalGate from './plugins/portal-gate/index.js';
import worldLink, { lang as worldLinkLang } from 'metaroom/plugins/world-link';

// ---- 土台（言語・プラグインのホスト・描画・画面の枠・通知・ダイアログ・キー操作・設定画面。metaroom の createMetaroom） ----
const app = createMetaroom({
  title: 'metaroom sample',
  assets,
  shaders,
  lang: [
    { ja_jp, en_us },
    lampLang,
    chatLang,
    emoteLang,
    emoteCustomizeLang,
    expressionCustomizeLang,
    multiplayerLang,
    worldLinkLang
  ],
  background: 0x1f2937,
  keys: { load: () => loadPref('sample:keys', {}), save: (value) => savePref('sample:keys', value) }
});
const { t, frame, scene, camera, host, hooks, dialog, showToast } = app;
const settings = app.settings;
const menu = app.menu;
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
// 部屋と庭は別のエリア。それぞれのグループに入れ、今いるエリアだけを表示する
const roomGroup = new THREE.Group();
const gardenGroup = new THREE.Group();
scene.add(roomGroup, gardenGroup);
const HALF = 4;
const CEILING = 2.8;
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(HALF * 2, HALF * 2),
  new THREE.MeshStandardMaterial({ color: 0x9ca3af })
);
floor.rotation.x = -Math.PI / 2;
// 壁の箱の底面と同じ高さだとちらつくため、床をわずかに上げる
floor.position.y = 0.002;
roomGroup.add(floor);
const wallMaterial = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, side: THREE.BackSide });
const walls = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2, CEILING, HALF * 2), wallMaterial);
walls.position.y = CEILING / 2;
roomGroup.add(walls);

// 当たり判定のある箱。topY を持つ箱には乗れる
const colliders = [];
function addBox({ x, z, w, d, h, color }) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color }));
  mesh.position.set(x, h / 2, z);
  roomGroup.add(mesh);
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
  // 背もたれは、座った人が向く方向（faceYaw）の反対側に置く
  back.position.set(0, seat.seatY + 0.25, -0.2);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, seat.seatY), material);
  leg.position.y = seat.seatY / 2;
  chair.add(seatMesh, back, leg);
  chair.position.set(seat.x, 0, seat.wz);
  chair.rotation.y = seat.faceYaw;
  roomGroup.add(chair);
}

// ---- 庭（部屋から離れた場所にある、もう1つのエリア。幅 10 m × 奥行き 10 m） ----
const GARDEN = { x: 0, z: -20, half: 5 };
const grass = new THREE.Mesh(
  new THREE.PlaneGeometry(GARDEN.half * 2, GARDEN.half * 2),
  new THREE.MeshStandardMaterial({ color: 0x4d7c0f })
);
grass.rotation.x = -Math.PI / 2;
grass.position.set(GARDEN.x, 0.002, GARDEN.z);
gardenGroup.add(grass);

// ---- エリア（歩ける空間。createPlayer が今いるエリアの範囲にプレイヤーとカメラを収める） ----
host.registries.register('area', 'room', {
  bounds: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF },
  group: roomGroup,
  colliders: () => colliders,
  supports: () => colliders
});
host.registries.register('area', 'garden', {
  group: gardenGroup,
  bounds: {
    minX: GARDEN.x - GARDEN.half,
    maxX: GARDEN.x + GARDEN.half,
    minZ: GARDEN.z - GARDEN.half,
    maxZ: GARDEN.z + GARDEN.half
  }
});

// ---- ポータル（portal プラグイン。入ると、もう一方のエリアのポータルの前へ移る） ----
const gates = [
  { id: 'to-garden', areas: ['room', 'garden'], at: [-2.5, -HALF + 0.3], rotation: 0, color: 0x38bdf8 },
  {
    id: 'to-room',
    areas: ['garden', 'room'],
    at: [GARDEN.x, GARDEN.z + GARDEN.half - 0.5],
    rotation: Math.PI,
    color: 0xf472b6
  }
];
host.use(portalGate());
for (const def of gates) {
  def.gate = host.plugins.get('portal-gate').create({ color: def.color });
  def.gate.position.set(def.at[0], 0, def.at[1]);
  def.gate.rotation.y = def.rotation;
  (def.areas[0] === 'room' ? roomGroup : gardenGroup).add(def.gate);
}
// 移った先は、向こうのポータルの 1.2 m 手前で、ポータルに背を向ける
const exitOf = (id) => {
  const { at, rotation } = gates.find((g) => g.id === id);
  return { x: at[0] + Math.sin(rotation) * 1.2, z: at[1] + Math.cos(rotation) * 1.2, facing: rotation };
};
// ---- エモート（emotes プラグイン。メニューから選ぶ） ----
host.use(emotes());
// 自分と参加者の足音（audio プラグイン）
host.use(audio({ volumeKey: 'sample:volume' }));

// ---- プレイヤー（metaroom の createPlayer。アバター・移動・座る・視点・写真・Webカメラ追跡） ----
// アバターは VRM・GLB・FBX・MMD・ZIP・unitypackage・フォルダを読み込める
const SPAWN = new THREE.Vector3(0, 0, 2);
const avatarName = document.getElementById('avatar-name-label');
const resetAvatar = document.getElementById('btn-reset-avatar');
const clothButton = document.getElementById('btn-cloth');
const me = createPlayer(app, {
  spawn: SPAWN.toArray(),
  ceiling: CEILING,
  // 歩ける範囲と当たり判定は、上で登録したエリアから決まる
  seats: () => seats,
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
  photo: { filePrefix: 'metaroom-sample' }
});
const { avatar, movement, sitState, gait, emote } = me;
const player = me.group;
// エモートと表情のカスタマイズ（メニューの「エモート」「表情」に項目を加える）
host.use(emoteCustomize({ player: me }));
host.use(expressionCustomize({ player: me }));
// ポータルはプレイヤーを動かすため、createPlayer の後で使う
host.use(
  portal({
    area: 'room',
    player: { group: player },
    posture: {
      isSitting: () => sitState.active,
      isJumping: () => movement.jump.active,
      isProne: () => movement.isProne()
    },
    portals: gates.map(({ id, areas, gate }) => {
      const other = id === 'to-garden' ? 'to-room' : 'to-garden';
      return {
        id,
        areas,
        anchor: gate,
        reach: 0.5,
        auto: true,
        teleport: true,
        destination: () => exitOf(other),
        facing: () => exitOf(other).facing
      };
    })
  })
);

// ---- ほかのワールドへのポータル（world-link プラグイン） ----
// サンプルでは同じページへつなぐ。移った先では、庭のこのポータルの前に着く
const WORLD_GATE = { x: GARDEN.x + 3, z: GARDEN.z - GARDEN.half + 0.5 };
const worldGate = host.plugins.get('portal-gate').create({ color: 0xa78bfa });
worldGate.position.set(WORLD_GATE.x, 0, WORLD_GATE.z);
gardenGroup.add(worldGate);
host.use(
  worldLink({
    player: { group: player },
    links: [
      {
        id: 'sample-world',
        url: './',
        spawn: 'world-gate',
        area: 'garden',
        anchor: worldGate,
        reach: 0.5,
        auto: true,
        name: 'metaroom sample'
      }
    ],
    arrive: ({ spawn }) => {
      if (spawn !== 'world-gate') return;
      host.plugins.get('portal').setArea('garden');
      player.position.set(WORLD_GATE.x, 0, WORLD_GATE.z + 1.2);
      player.rotation.y = 0;
      me.view.setYaw(0);
    }
  })
);

avatarName.textContent = avatar.name;
const avatarInput = document.getElementById('avatar-input');
avatarInput.accept = AVATAR_FILE_ACCEPT;
resetAvatar.addEventListener('click', () => avatar.reset());
clothButton.addEventListener('click', () => avatar.cycleClothTexture());
bindFileInputs([avatarInput, document.getElementById('avatar-folder')], (files) => avatar.loadFiles(files));
bindFileDrop({ overlay: document.getElementById('drop-overlay'), onFiles: (files) => avatar.loadFiles(files) });
void avatar.restore();

// ---- プラグイン ----
host.use(lamp({ scene: roomGroup, position: new THREE.Vector3(2.8, 0, 2.8) }));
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

// ---- キー操作（調べる・チャット。メニューは createMetaroom、移動・姿勢・視点・写真は createPlayer が登録する） ----
const SAMPLE_KEYS = { interact: 'KeyE' };
for (const [id, key] of Object.entries(SAMPLE_KEYS))
  host.registries.register('keybind', id, { key, label: t(`sample.keys.${id}`), group: t('sample.settings.other') });

// ---- 設定（画質・キー設定は createMetaroom、表示・アバターは createPlayer、サウンドは audio プラグインが加える） ----
document.getElementById('btn-settings').addEventListener('click', () => settings.open());
// ---- アクションメニュー（R） ----
// 部屋のパネルやチャットを開いている間は開かない
hooks.guard('menu:open', () => !roomDialog.open && !chatUi.overlay.isOpen());
// 表情・エモート・速度・視点・アバター・座るは createPlayer が加える。ここではサンプルの項目を加える
host.menu.add('root', () => [
  {
    label: t('lamp.name'),
    icon: 'lightbulb',
    order: 70,
    run: () => host.registries.of('interactable').get('lamp')?.action().run()
  }
]);
host.menu.add('tools', () => [
  { label: t('sample.menu.avatar'), icon: 'user-gear', order: 20, dialog: true, run: () => avatarInput.click() },
  {
    label: t('sample.menu.avatarReset'),
    icon: 'rotate-left',
    order: 21,
    visible: () => avatar.hasSource(avatar.root),
    run: () => avatar.reset()
  },
  { label: t('sample.menu.respawn'), icon: 'house', order: 30, run: () => player.position.copy(SPAWN) }
]);
// 右下のバーのメニューのボタンは createMetaroom、視点と写真のボタンは createPlayer が扱う
// キー操作は createPlayer が行う。部屋のパネルやチャットを開いている間は渡さず、Enter でチャットを開く
hooks.guard('input:keydown', (e) => {
  if (roomDialog.open || chatUi.overlay.isOpen()) return false;
  if (e.code !== 'Enter' || e.repeat || dialog.isDialogOpen() || e.target.closest?.('input, textarea')) return true;
  e.preventDefault();
  chatUi.overlay.open();
  return false;
});

// ---- 調べる ----
// 近くの操作は、登録先 interactable から createPlayer が選び、案内のボタン（btn-action）に出す

// ---- 毎フレーム ----
// 移動・ポーズ・カメラ・描画は createPlayer の update が行う（描画するため true を返す）
app.start((dt) => {
  mp.update(dt);
  return me.update(dt);
});
