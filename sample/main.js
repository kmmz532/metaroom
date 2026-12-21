// metaroom のサンプルの部屋。metaroom の部品だけで、歩ける部屋とプラグインを組み立てる
import 'metaroom/ui/style.css';
import './style.css';
import { createPlayer, createMetaroom } from 'metaroom';
import { createDestinationRegistry, createTransition } from 'metaroom/world';
import * as THREE from 'three';
import help from './plugins/help/index.js';
import { createLobby } from './rooms/lobby/index.js';
import { GARDEN, HOTEL_SITE } from './rooms/garden/index.js';
import { installGarden } from './rooms/garden/install.js';
import { GATE_SITES } from './rooms/garden/gate-sites.js';
import { installAiTestRoom, AI_TEST_AREA, AI_TEST_ORIGIN } from './rooms/ai-test-room/index.js';
import { createFambiaFactoryRoom, FAMBIA_FACTORY_AREA, FAMBIA_FACTORY_BOUNDS, FAMBIA_FACTORY_ORIGIN } from './rooms/fambia-factory/index.js';
import fambiaFactory from './plugins/fambia-factory/index.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { AVATAR_FILE_ACCEPT } from 'metaroom/avatar/avatar-loader.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { bindFileDrop, bindFileInputs } from 'metaroom/ui/file-drop.js';
import aiCompanion, { lang as aiCompanionLang } from './plugins/ai-companion/index.js';
import avatarCustomize, { lang as avatarCustomizeLang } from 'metaroom/plugins/avatar-customize';
import chat, { lang as chatLang } from 'metaroom/plugins/chat';
import chatMarkdown from 'metaroom/plugins/chat-markdown';
import command from 'metaroom/plugins/command';
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import emoteCustomize, { lang as emoteCustomizeLang } from 'metaroom/plugins/emote-customize';
import expressionCustomize, { lang as expressionCustomizeLang } from 'metaroom/plugins/expression-customize';
import multiplayer, { lang as multiplayerLang } from 'metaroom/plugins/multiplayer';
import surprised from './plugins/surprised/index.js';
import { startSamplePwa } from './pwa.js';
import assets, { shaders } from 'virtual:metaroom-assets';
import avatars from 'virtual:metaroom-avatars';
import audio from 'metaroom/plugins/audio';
import { lang as paintLang } from 'metaroom/plugins/paint';
import debug from 'metaroom/plugins/debug';
import portal from 'metaroom/plugins/portal';
import portalGate from './plugins/portal-gate/index.js';
import shaderStyles from 'metaroom/plugins/shaders';
import worldLink, { lang as worldLinkLang } from 'metaroom/plugins/world-link';
import nightHotel, { lang as hotelLang } from './plugins/night-hotel/index.js';
import whichShoji from './plugins/which-shoji/index.js';
import { SHOJI_AREA } from './rooms/which-shoji/layout.js';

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
// 自動計測用。URL に ?debug を付けたときだけ、アプリをページから触れるようにする
if (new URLSearchParams(location.search).has('debug')) globalThis.metaroomSample = app;

const { t, frame, scene, host, hooks, dialog, showToast } = app;
const settings = app.settings;
let autoPortal = loadPref('sample:auto-portal', true, (value) => typeof value === 'boolean');
host.settings.add({
  id: 'portal',
  label: t('sample.portal.settings'),
  items: [{ type: 'toggle', label: t('sample.portal.auto'), value: () => autoPortal, set: (value) => {
    autoPortal = Boolean(value);
    savePref('sample:auto-portal', autoPortal);
  } }, { type: 'toggle', label: t('sample.portal.view'), value: () => host.plugins.get('portal-gate').showsView(), set: (value) => {
    host.plugins.get('portal-gate').setShowView(value);
    savePref('sample:portal-view', Boolean(value));
  } }]
});
const menu = app.menu;
// デバッグ（URL に ?debug=1 を付けると、重さの数値と記録のパネルを表示する）
host.use(debug());
const { log: debugLog, enabled: debugging } = host.plugins.get('debug');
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
const fambiaFactoryRoot = new THREE.Group();
scene.add(roomGroup, gardenGroup, fambiaFactoryRoot);
const HALF = 4;
const CEILING = 2.8;
const { colliders, seats, surfaceAt } = createLobby(roomGroup, HALF, CEILING);

// ---- 庭（部屋から離れた場所にある、もう1つのエリア。幅 48 m × 奥行き 48 m） ----
const garden = installGarden(app, gardenGroup);
// Register factory definitions before constructing the room that consumes them.
host.use(fambiaFactory());
const fambiaFactoryWorld = createFambiaFactoryRoom(fambiaFactoryRoot, app);
fambiaFactoryRoot.visible = false;

// ---- エリア（歩ける空間。createPlayer が今いるエリアの範囲にプレイヤーとカメラを収める） ----
host.registries.register('area', FAMBIA_FACTORY_AREA, {
  bounds: FAMBIA_FACTORY_BOUNDS,
  group: fambiaFactoryRoot,
  colliders: () => fambiaFactoryWorld.colliders,
  supports: () => fambiaFactoryWorld.supports
});
host.registries.register('area', 'room', {
  bounds: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF },
  group: roomGroup,
  camera: { bounds: { minX: -HALF, maxX: HALF, minZ: -HALF - 0.65, maxZ: HALF } },
  colliders: () => colliders,
  supports: () => colliders.filter((box) => box.topY !== undefined)
});

// ---- ポータル（portal プラグイン。入ると、もう一方のエリアのポータルの前へ移る） ----
const gates = [
  { id: 'to-garden', pair: 'to-room', areas: ['room', 'garden'], at: [-2.5, -HALF + 0.3], rotation: 0, color: 0x38bdf8,
    name: t('sample.portal.garden'), view: 'garden/portal-view' },
  {
    id: 'to-room', pair: 'to-garden',
    areas: ['garden', 'room'],
    at: [GARDEN.x + GATE_SITES.lobby.x, GARDEN.z + GATE_SITES.lobby.z],
    rotation: GATE_SITES.lobby.yaw,
    color: 0xf472b6,
    name: t('sample.portal.room'),
    view: 'lobby/portal-view'
  },
  {
    id: 'to-fambia-factory', pair: 'to-fambia-garden',
    areas: ['garden', FAMBIA_FACTORY_AREA],
    at: [GARDEN.x + GATE_SITES['fambia-factory'].x, GARDEN.z + GATE_SITES['fambia-factory'].z],
    rotation: GATE_SITES['fambia-factory'].yaw,
    color: 0xf59e0b,
    name: 'Fambia Factory',
    view: 'fambia-factory/portal-view'
  },
  {
    id: 'to-fambia-garden', pair: 'to-fambia-factory',
    areas: [FAMBIA_FACTORY_AREA, 'garden'],
    at: [FAMBIA_FACTORY_ORIGIN.x, FAMBIA_FACTORY_ORIGIN.z],
    rotation: Math.PI,
    color: 0x34d399,
    name: 'Garden',
    view: 'garden/portal-view'
  }
];
host.use(portalGate({ showView: loadPref('sample:portal-view', true, (value) => typeof value === 'boolean') }));
for (const def of gates) {
  def.gate = host.plugins.get('portal-gate').create({
    color: def.color, view: def.view, sign: { name: def.name, note: t('sample.portal.to') }
  });
  def.gate.position.set(def.at[0], 0, def.at[1]);
  def.gate.rotation.y = def.rotation;
  const areaGroups = { room: roomGroup, garden: gardenGroup, [FAMBIA_FACTORY_AREA]: fambiaFactoryRoot };
  areaGroups[def.areas[0]].add(def.gate);
}
// 移った先は、向こうのポータルの1.2 m 手前で、ポータルに背を向ける
const exitOf = (id) => {
  const { at, rotation } = gates.find((g) => g.id === id);
  return { x: at[0] + Math.sin(rotation) * 1.2, z: at[1] + Math.cos(rotation) * 1.2, facing: rotation };
};
// ---- エモート（emotes プラグイン。メニューから選ぶ） ----
host.use(emotes());
// 自分と参加者の足音（audio プラグイン）
host.use(audio({ volumeKey: 'sample:volume', effects: { 'audio/ball-bounce': { url: 'data:audio/wav;base64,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', gain: 0.65 } } }));

// ---- プレイヤー（metaroom の createPlayer。アバター・移動・座る・視点・写真・Webカメラ追跡） ----
// アバターは VRM・GLB・FBX・MMD・ZIP・unitypackage・フォルダを読み込める
const SPAWN = new THREE.Vector3(0, 0, 2);
const avatarName = document.getElementById('avatar-name-label');
const resetAvatar = document.getElementById('btn-reset-avatar');
const clothButton = document.getElementById('btn-cloth');
let aiTestSeats = [];
const areaSeats = () => {
  const area = host.plugins.get('portal')?.area() ?? 'room';
  return area === 'garden' ? garden.seats : area === AI_TEST_AREA ? aiTestSeats : area === 'room' ? seats : [];
};
hooks.filter('floor:surface', (surface, { x, z }) =>
  (host.plugins.get('portal')?.area() ?? 'room') === 'room' ? surfaceAt(x, z) : surface
);
const me = createPlayer(app, {
  spawn: SPAWN.toArray(),
  ceiling: CEILING,
  // 歩ける範囲と当たり判定は、上で登録したエリアから決まる
  seats: areaSeats,
  prefPrefix: 'sample:',
  blocked: () => menu.state.open || Boolean(host.plugins.get('multiplayer')?.isPanelOpen?.()) || Boolean(host.plugins.get('chat')?.overlay?.isOpen?.()),
  avatar: {
    // sample/avatars/ に置いた VRM（表示名と身長は avatars.json）。動作確認用に、URL に ?noavatar を付けると読み込まない
    defaultModels: new URLSearchParams(location.search).has('noavatar') ? [] : avatars,
    debug: debugging,
    debugLog,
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
host.registries.register('debug-pick', 'avatar', () => avatar.root);
if (globalThis.metaroomSample) globalThis.metaroomSample.player = me;
host.use(avatarCustomize({ player: me, storageKey: 'sample:avatar-custom' }));
// エモートと表情のカスタマイズ（メニューの「エモート」「表情」に項目を加える）
host.use(emoteCustomize({ player: me }));
host.use(expressionCustomize({ player: me }));
// ポータルはプレイヤーを動かすため、createPlayer の後で使う
host.use(
  portal({
    area: 'room',
    player: { group: player },
    view: { setYaw: (yaw) => me.view.setYaw(yaw) },
    posture: {
      isSitting: () => sitState.active,
      isJumping: () => movement.jump.active,
      isProne: () => movement.isProne()
    },
    portals: gates.map(({ id, pair, areas, gate, name }) => {
      const other = pair;
      return {
        id,
        areas,
        anchor: gate,
        name,
        reach: 0.5,
        auto: () => autoPortal,
        teleport: true,
        destination: () => exitOf(other),
        facing: () => exitOf(other).facing
      };
    })
  })
);

// ---- ほかのワールドへのポータル（world-link プラグイン） ----
// 部室のワールドへつなぐ。spawn に world-gate を付けて開かれたときは、庭のこのポータルの前に着く
const WORLD_GATE = { x: GARDEN.x + GATE_SITES.clubroom.x, z: GARDEN.z + GATE_SITES.clubroom.z };
const worldGate = host.plugins.get('portal-gate').create({
  color: 0xa78bfa, external: true, view: 'clubroom/portal-view', sign: { name: t('sample.world.clubroom'), note: t('sample.portal.toWorld') }
});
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
        auto: () => autoPortal,
        name: () => t('sample.world.clubroom')
      }
    ],
    // world-gate はこのポータルの前、それ以外は庭の場所の名前（stage など）に着く
    arrive: ({ spawn }) => {
      const point = spawn === 'world-gate' ? { x: WORLD_GATE.x, z: WORLD_GATE.z + 1.2, yaw: 0 } : garden.spawnPoint(spawn);
      if (!point) return;
      host.plugins.get('portal').setArea('garden');
      player.position.set(point.x, 0, point.z);
      player.rotation.y = point.yaw;
      me.view.setYaw(point.yaw);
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
host.use(command());
host.use(chatMarkdown());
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
const balls = () => ['ball', 'garden-ball-2'].map((id) => host.plugins.get(id)).filter(Boolean);
host.use(aiCompanion({ avatars, seats: areaSeats, balls }));
// Register AI-test-room game adapters after ai-companion defines its ai-game registry.
aiTestSeats = installAiTestRoom(app, gardenGroup, () => autoPortal, me);
garden.installPlay({ player: me });
host.use(nightHotel({
  roomGroup,
  extraEntrances: [{
    area: 'garden',
    group: gardenGroup,
    entrance: { x: GARDEN.x + HOTEL_SITE.x, z: GARDEN.z + HOTEL_SITE.z + 1.35 },
    returnPosition: { x: GARDEN.x + HOTEL_SITE.x, z: GARDEN.z + HOTEL_SITE.z + 3.5 }
  }]
}));
host.use(whichShoji());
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
// 視点切り替えは右下の専用ボタンに集約し、メニューには場所移動を置く。
const portalApi = host.plugins.get('portal');
const canTravel = () => !portalApi.isUsing() && player.position.y === 0 &&
  !movement.jump.active && !sitState.active && !movement.isProne();
function leaveStages() {
  me.interaction?.cancelApproach();
  host.plugins.get('night-hotel').leave();
  host.plugins.get(SHOJI_AREA).leave();
}
// Place menu and respawn issue the same Destination request (V2-04);
// arrival position/facing are resolved by the registry, and a failed or
// duplicate request keeps the current safe location.
const destinations = createDestinationRegistry();
const registerDestination = (area, point, yaw = point.yaw ?? 0) =>
  destinations.register({ worldId: 'sample', areaId: area, spawnId: 'entrance' },
    () => ({ position: [point.x, 0, point.z], yaw }));
registerDestination('garden', garden.spawnPoint('stage'));
registerDestination('room', SPAWN, 0);
registerDestination(AI_TEST_AREA, { x: AI_TEST_ORIGIN.x, z: AI_TEST_ORIGIN.z + 3.8 }, Math.PI);
registerDestination(FAMBIA_FACTORY_AREA,
  { x: FAMBIA_FACTORY_ORIGIN.x, z: FAMBIA_FACTORY_ORIGIN.z + 5 }, Math.PI);
const transition = createTransition({
  registry: destinations,
  current: { worldId: 'sample', areaId: 'room', spawnId: 'entrance' },
  apply: ({ destination, arrival }) => {
    leaveStages();
    portalApi.setArea(destination.areaId);
    player.position.set(...arrival.position);
    player.rotation.y = arrival.yaw;
    me.view.setYaw(arrival.yaw);
  }
});
async function travelTo(area, { force = false } = {}) {
  if ((!force && !canTravel()) || portalApi.isUsing() || transition.inProgress()) {
    showToast(t('sample.location.unavailable'));
    return;
  }
  const result = await transition.request(
    { worldId: 'sample', areaId: area, spawnId: 'entrance' });
  if (!result.ok) showToast(t('sample.location.unavailable'));
}
function visitHorror(area) {
  if (portalApi.area() === area) return;
  if (!canTravel()) {
    showToast(t('sample.location.unavailable'));
    return;
  }
  leaveStages();
  if (!host.plugins.get(area).visitFirstRoom()) showToast(t('sample.location.unavailable'));
}
hooks.filter('menu:items', (items) => items.map((item) => item.icon !== 'video' ? item : ({
  ...item,
  label: t('sample.menu.locations'),
  icon: 'map',
  children: () => [
    { label: t('sample.location.garden'), icon: 'trees', active: portalApi.area() === 'garden', run: () => travelTo('garden') },
    { label: t('sample.location.lobby'), icon: 'door-open', active: portalApi.area() === 'room', run: () => travelTo('room', { force: true }) },
    { label: t('sample.location.aiTest'), icon: 'flask-conical', active: portalApi.area() === AI_TEST_AREA, run: () => travelTo(AI_TEST_AREA) },
    { label: t('sample.location.factory'), icon: 'factory', active: portalApi.area() === FAMBIA_FACTORY_AREA, run: () => travelTo(FAMBIA_FACTORY_AREA) },
    { label: t('sample.location.hotel'), icon: 'moon', active: portalApi.area() === 'night-hotel', run: () => visitHorror('night-hotel') },
    { label: t('sample.location.shoji'), icon: 'door-open', active: portalApi.area() === SHOJI_AREA, run: () => visitHorror(SHOJI_AREA) },
    { label: t('sample.world.clubroom'), icon: 'globe', run: () => {
      if (!host.plugins.get('world-link').use('clubroom')) showToast(t('sample.location.unavailable'));
    } }
  ]
})));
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
  { label: t('sample.menu.respawn'), icon: 'house', order: 30, run: () => travelTo('room') }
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
