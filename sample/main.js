// metaroom のサンプルの部屋。metaroom の部品だけで、歩ける部屋とプラグインを組み立てる
import 'metaroom/ui/style.css';
import './style.css';
import { createPlayer, createMetaroom } from 'metaroom';
import * as THREE from 'three';
import help from './plugins/help/index.js';
import { createLobby } from './rooms/lobby/index.js';
import { GARDEN, createGarden } from './rooms/garden/index.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { AVATAR_FILE_ACCEPT } from 'metaroom/avatar/avatar-loader.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { bindFileDrop, bindFileInputs } from 'metaroom/ui/file-drop.js';
import aiCompanion, { lang as aiCompanionLang } from './plugins/ai-companion/index.js';
import avatarCustomize, { lang as avatarCustomizeLang } from 'metaroom/plugins/avatar-customize';
import chat, { lang as chatLang } from 'metaroom/plugins/chat';
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import emoteCustomize, { lang as emoteCustomizeLang } from 'metaroom/plugins/emote-customize';
import expressionCustomize, { lang as expressionCustomizeLang } from 'metaroom/plugins/expression-customize';
import multiplayer, { lang as multiplayerLang } from 'metaroom/plugins/multiplayer';
import surprised from './plugins/surprised/index.js';
import { startSamplePwa } from './pwa.js';
import assets, { shaders } from 'virtual:metaroom-assets';
import avatars from 'virtual:metaroom-avatars';
import audio from 'metaroom/plugins/audio';
import screen from 'metaroom/plugins/screen';
import paint, { lang as paintLang } from 'metaroom/plugins/paint';
import spatialPen from 'metaroom/plugins/spatial-pen';
import ball from 'metaroom/plugins/ball';
import mirror from 'metaroom/plugins/mirror';
import portal from 'metaroom/plugins/portal';
import portalGate from './plugins/portal-gate/index.js';
import shaderStyles from 'metaroom/plugins/shaders';
import worldLink, { lang as worldLinkLang } from 'metaroom/plugins/world-link';
import nightHotel, { lang as hotelLang } from './plugins/night-hotel/index.js';

// ---- 土台（言語・プラグインのホスト・描画・画面の枠・通知・ダイアログ・キー操作・設定画面。metaroom の createMetaroom） ----
const app = createMetaroom({
  title: 'metaroom sample',
  assets,
  shaders,
  lang: [
    { ja_jp, en_us },
    chatLang,
    emoteLang,
    emoteCustomizeLang,
    expressionCustomizeLang,
    avatarCustomizeLang,
    multiplayerLang,
    worldLinkLang,
    aiCompanionLang,
    hotelLang,
    paintLang
  ],
  background: 0x1f2937,
  keys: { load: () => loadPref('sample:keys', {}), save: (value) => savePref('sample:keys', value) }
});
const { t, frame, scene, host, hooks, dialog, showToast } = app;
const settings = app.settings;
const menu = app.menu;
host.use(help({frame}));
frame.toolbar.append(document.getElementById('toolbar-items').content.cloneNode(true));
frame.addButton({ area: 'toolbarEnd', id: 'btn-settings', icon: 'gear', label: t('sample.menu.settings') });
frame.addButton({ area: 'toolbarEnd', id: 'btn-help', label: t('sample.bar.help'), onClick: () => frame.toggleHelp() });
frame.addButton({ area: 'action', id: 'btn-action', className: 'hidden' });
frame.addButton({ area: 'action', id: 'btn-sit-sub', className: 'hidden' });
frame.addButton({ area: 'view', id: 'btn-action-menu', label: t('sample.menu.title'), shortcut: 'menu' });
frame.addButton({ area: 'view', id: 'btn-photo', label: t('sample.bar.photo'), shortcut: 'photo' });
frame.addButton({ area: 'view', id: 'btn-view' });
for (const element of document.querySelectorAll('[data-t]')) element.textContent = t(element.dataset.t);
for (const element of document.querySelectorAll('[data-t-placeholder]'))
  element.placeholder = t(element.dataset.tPlaceholder);

// ---- 描画 ----
const samplePwa=import.meta.env.PROD?startSamplePwa({onUpdate:()=>showToast(t('sample.update.available'))}):null;
// 天井からの光は、影を付ける見た目（shaders プラグイン）のときだけ点ける
const ceilingLight = new THREE.DirectionalLight(0xffffff, 0);
ceilingLight.userData.shadowIntensity = 1;
scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.2), ceilingLight);

// ---- 部屋（幅 8 m × 奥行き 8 m、天井 2.8 m） ----
// 部屋と庭は別のエリア。それぞれのグループに入れ、今いるエリアだけを表示する
const roomGroup = new THREE.Group();
const gardenGroup = new THREE.Group();
scene.add(roomGroup, gardenGroup);
const HALF = 4;
const CEILING = 2.8;
const { colliders, seats } = createLobby(roomGroup, HALF, CEILING);

// ---- 庭（部屋から離れた場所にある、もう1つのエリア。幅 48 m × 奥行き 48 m） ----
const garden = createGarden(gardenGroup);
hooks.on('frame', garden.update);
host.use(screen());
const gardenScreens = host.plugins.get('screen');
gardenScreens.add('garden-stage', { mesh: garden.screen, size: [7.2, 2.4] });
host.use(paint({
  id: 'garden-paint',
  texture: garden.boardTexture,
  storageKey: 'sample:garden-board',
  sharedKey: 'garden.board',
  openDialog: (...args) => dialog.openDialog(...args),
  onDialogClose: (fn) => dialog.onDialogClose(fn),
  showToast
}));
const gardenVideo = document.createElement('video');
gardenVideo.playsInline = true;
gardenVideo.crossOrigin = 'anonymous';
host.menu.add('tools', () => [
  {
    label: 'Garden: Whiteboard',
    visible: () => host.plugins.get('portal')?.area() === 'garden',
    dialog: true,
    run: () => host.plugins.get('garden-paint').open()
  },
  {
    label: 'Garden: Video',
    visible: () => host.plugins.get('portal')?.area() === 'garden',
    dialog: true,
    run: () => {
      const panel = document.createElement('div');
      const url = document.createElement('input');
      url.type = 'url';
      url.placeholder = 'https://example.org/video.mp4';
      const play = document.createElement('button');
      play.textContent = 'Play';
      play.onclick = async () => {
        try {
          const source = new URL(url.value);
          if (source.protocol !== 'https:' || source.username || source.password) throw new Error('HTTPS URL required');
          gardenVideo.src = source.href;
          gardenScreens.showVideo('garden-stage', gardenVideo);
          await gardenVideo.play();
        } catch {
          showToast('Unable to play video');
        }
      };
      const stop = document.createElement('button');
      stop.textContent = 'Stop';
      stop.onclick = () => {
        gardenVideo.pause();
        gardenVideo.removeAttribute('src');
        gardenVideo.load();
        gardenScreens.clear('garden-stage');
      };
      panel.append(url, play, stop);
      dialog.openDialog('garden-video', 'Garden video', panel);
    }
  }
]);
hooks.on('frame', () => {
  if (!gardenGroup.visible && !gardenVideo.paused) gardenVideo.pause();
});

// ---- エリア（歩ける空間。createPlayer が今いるエリアの範囲にプレイヤーとカメラを収める） ----
host.registries.register('area', 'room', {
  bounds: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF },
  group: roomGroup,
  camera: { bounds: { minX: -HALF, maxX: HALF, minZ: -HALF - 0.65, maxZ: HALF } },
  colliders: () => colliders,
  supports: () => colliders.filter((box) => box.topY !== undefined)
});
host.registries.register('area', 'garden', {
  group: gardenGroup,
  bounds: {
    minX: GARDEN.x - GARDEN.half,
    maxX: GARDEN.x + GARDEN.half,
    minZ: GARDEN.z - GARDEN.half,
    maxZ: GARDEN.z + GARDEN.half
  },
  colliders: () => garden.colliders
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
const areaSeats = () => {
  const area = host.plugins.get('portal')?.area() ?? 'room';
  return area === 'garden' ? garden.seats : area === 'room' ? seats : [];
};
const me = createPlayer(app, {
  spawn: SPAWN.toArray(),
  ceiling: CEILING,
  // 歩ける範囲と当たり判定は、上で登録したエリアから決まる
  seats: areaSeats,
  prefPrefix: 'sample:',
  blocked: () => menu.state.open || roomDialog.open || chatUi.overlay.isOpen(),
  avatar: {
    // sample/avatars/ に置いた VRM（表示名と身長は avatars.json）。動作確認用に、URL に ?noavatar を付けると読み込まない
    defaultModels: new URLSearchParams(location.search).has('noavatar') ? [] : avatars,
    session: { dbName: 'metaroom-sample', cookieName: 'metaroom_sample_avatar' },
    onChange({ name, isDefault, hasClothVariants }) {
      avatarName.textContent = name;
      resetAvatar.classList.toggle('hidden', isDefault);
      clothButton.classList.toggle('hidden', !hasClothVariants);
    }
  },
  photo: { filePrefix: 'metaroom-sample' }
});
const { avatar, movement, sitState } = me;
const player = me.group;
host.use(avatarCustomize({ player: me, storageKey: 'sample:avatar-custom' }));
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

// ---- 庭の鏡（mirror プラグイン） ----
host.use(mirror({ prefPrefix: 'sample:' }));
const gardenMirror = host.plugins.get('mirror').create({ width: 8, height: 2.8, frame: 0x505b61 });
gardenMirror.position.set(GARDEN.x + 19.65, 0.1, GARDEN.z);
gardenMirror.rotation.y = -Math.PI / 2;
gardenGroup.add(gardenMirror);

// ---- ほかのワールドへのポータル（world-link プラグイン） ----
// 部室のワールドへつなぐ。spawn に world-gate を付けて開かれたときは、庭のこのポータルの前に着く
const WORLD_GATE = { x: GARDEN.x + 3, z: GARDEN.z - GARDEN.half + 0.5 };
const worldGate = host.plugins.get('portal-gate').create({ color: 0xa78bfa });
worldGate.position.set(WORLD_GATE.x, 0, WORLD_GATE.z);
gardenGroup.add(worldGate);
host.use(
  worldLink({
    player: { group: player },
    links: [
      {
        id: 'clubroom',
        url: 'https://osu-denken.net/clubroom-walkthrough/',
        carry: true,
        area: 'garden',
        anchor: worldGate,
        reach: 0.5,
        auto: true,
        name: () => t('sample.world.clubroom')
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
host.use(shaderStyles({ prefPrefix: 'sample:' }));

// ---- チャット（chat プラグインの画面。送受信はマルチプレイが行う） ----
host.use(chat({ t, toolbar: document.querySelector('.toolbar') }));
const chatUi = host.plugins.get('chat');
// ---- マルチプレイ（multiplayer プラグイン。パネルとボタンはプラグインが作り、プレイヤーとチャットにもつなぐ） ----
host.use(
  multiplayer({
    idPrefix: 'metaroom-sample-',
    bounds:{x:2048,yMin:-32,yMax:32,z:2048},
    nameStorageKey: 'metaroom-sample:player-name',
    sharePreferenceKey: 'metaroom-sample:avatar-sharing:v1',
    toolbar: document.querySelector('.toolbar')
  })
);
const mp = host.plugins.get('multiplayer');
// AIの仲間。設定画面で有効にするまで、姿・メニュー・会話モデルは用意しない
host.use(aiCompanion({ avatars, seats: areaSeats }));
let memberBoardKey = '';
hooks.on('frame', () => {
  if (!gardenGroup.visible) return;
  const mp = host.plugins.get('multiplayer');
  const rows = mp.isConnected()
    ? ['Online: ' + (mp.members().length + 1), 'You', ...mp.members().map(id => mp.memberLabel(id))]
    : ['Offline', 'You'];
  const key = JSON.stringify(rows);
  if (key !== memberBoardKey) {
    memberBoardKey = key;
    garden.updateMembers(rows);
  }
});
host.use(spatialPen({
  group: gardenGroup,
  area: 'garden',
  spawn: { x: GARDEN.x - 16, z: GARDEN.z + 6.5 },
  bounds: { minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half, minZ: GARDEN.z - GARDEN.half, maxZ: GARDEN.z + GARDEN.half }
}));
host.use(ball({
  group: gardenGroup,
  area: 'garden',
  spawn: { x: GARDEN.x - 16, z: GARDEN.z + 12 },
  bounds: { minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half, minZ: GARDEN.z - GARDEN.half, maxZ: GARDEN.z + GARDEN.half },
  colliders: () => garden.colliders
}));
host.use(ball({
  id: 'garden-ball-2',
  group: gardenGroup,
  area: 'garden',
  spawn: { x: GARDEN.x - 12, z: GARDEN.z + 12 },
  bounds: { minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half, minZ: GARDEN.z - GARDEN.half, maxZ: GARDEN.z + GARDEN.half },
  colliders: () => garden.colliders,
  radius: 0.16
}));
host.use(nightHotel({
  roomGroup,
  extraEntrances: [{
    area: 'garden',
    group: gardenGroup,
    entrance: { x: GARDEN.x - 3, z: GARDEN.z - GARDEN.half + 0.5 },
    returnPosition: { x: GARDEN.x - 3, z: GARDEN.z - GARDEN.half + 2 }
  }]
}));
host.use(surprised({ player: me }));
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
host.menu.add('tools', () => [
  { label: t('sample.update.check'), icon: 'arrows-rotate', order: 31, visible: () => Boolean(samplePwa) && host.plugins.get('portal').area()!=='night-hotel', run: async () => {
    try {const status=await samplePwa.update();if(status==='current')showToast(t('sample.update.current'));}
    catch {showToast(t('sample.update.error'));}
  } },
  { label: t('sample.menu.avatar'), icon: 'user-gear', order: 20, dialog: true, run: () => avatarInput.click() },
  {
    label: t('sample.menu.avatarReset'),
    icon: 'rotate-left',
    order: 21,
    visible: () => avatar.hasSource(avatar.root),
    run: () => avatar.reset()
  },
  { label: t('sample.menu.respawn'), icon: 'house', order: 30, run: () => {
    const portalApi = host.plugins.get('portal');
    if (portalApi.isUsing()) return;
    host.plugins.get('night-hotel').leave();
    portalApi.setArea('room');
    player.position.copy(SPAWN);
  } }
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
// 移動・ポーズ・カメラ・描画は createPlayer の update が行う
app.start((dt) => me.update(dt));
