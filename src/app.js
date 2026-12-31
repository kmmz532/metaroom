// metaroom のアプリの土台。言語・プラグインのホスト・描画・画面の枠・ダイアログ・通知・キー操作・設定画面・
// アクションメニュー・毎フレームの処理をまとめて作る。部屋・物・プラグインはアプリが登録する。
//
//   const app = createMetaroom({ title, help, locales, lang, container, renderer, background, menu })
//     title: 上部のバーのアプリ名 / help: 操作ガイド（文字列はテキスト。書式付きは Node または関数）
//     locales: 使う言語（既定 ['ja_jp', 'en_us']）/ lang: 追加する文字列の表の配列（{ ja_jp: {...}, en_us: {...} }）
//     container: 描画先の要素の id か要素（既定 'canvas-container'。既定の要素がなければ作る）
//     renderer: WebGLRenderer の追加の設定 / background: 背景色（既定は明るい灰色。lighting が false か0.5未満では黒に近い色）
//     lighting: 既定の照明。false で切り、0.2 などの数で明るさの倍率を指定する
//     viewDistance: 何 m 先まで描くか（既定 30）。広い屋外を見せる作品で大きくする。部屋（registries.room）の viewDistance があれば、そちらを使う
//     menu: { label, canOpen(), onOpen(), onClose(relock), isMovementKey(code) }（createRadialMenu に渡す）。
//       既定では、開くときにポインターロックを外し、閉じるときにフック menu:relock で戻すよう知らせる。
//       開けるかどうかはフック menu:open（判定）、移動のキーかどうかはフック menu:movement-key（書き換え。false とキーのコード）で決める
//     helpKey: 操作ガイドのキー（既定 KeyH）。アクションメニューの入口・標準項目・キーは menu プラグイン
//     assets: 素材の一覧（{ 名前: URL }。virtual:metaroom-assets）。app.assets.url(名前) で引く
//     shaders: シェーダーの一覧（virtual:metaroom-assets の shaders）。app.shaders.material(名前, 既定) で使う
//     settings: { keys, quality } 設定画面に「キー設定」「画質」の節を加えるか（既定はどちらも true）
//     keys: { load(), save(bindings), onChange(bindings) }（createControls に渡す）
//     plugins: プラグインの配列（pluginCafe() のようなプラグインそのもの、文字列URL、{ url, options }。書いた順に読み込む）。
//       { load: [...], exclude: ['chat'] } と書くと、exclude の id のプラグインは登録できない
//       （除外だけなら { exclude: [...] }）。既定プラグインの組は script版の入口だけが持ち、
//       plugins.defaults / plugins.options も script版だけの指定（Coreでは理由付きエラー）
//   app.loadPlugin(url, options) / app.loadPlugins([...]): URLのプラグインを読み込む（Promise<{ id, url, api }>）
//   app.pluginsReady: plugins 指定分の読み込み完了（プラグインidの配列。失敗すると理由付きでreject）
//   app.start(update): 描画ループを始める。毎フレーム update(dt) の後に emit('frame', dt, camera) を呼び、描画する。
//     update は描画済みなら true、別のカメラを使うなら { camera, rendered } を返す
//     update が描画を自分で行う場合は true を返す
//     起動時と、表示する部屋が変わったときは、シェーダーが揃うまで前の画面のまま待つ（shader-readiness.js）
//   app.objects.add/remove と addBox/addSphere/addCylinder/addFloor/addCollider/addInteractable/addSeat/addText/addLight: 制作者向けの小さなAPI（creator-api.js）。クラス形（BoxObject 等）は作って app.objects.add() で入れ、app.addBox 等の直下形も同じ
//   app.performance: 重さの計測（?debug のときだけ。performance-monitor.js）
//   app.hitches(): 画面が引っかかったフレームの記録（hitch-log.js）
import * as THREE from 'three';
import { reflectAmbientOnMetal } from './metal-ambient.js';
import { createTranslator, localeFromLanguage } from './i18n.js';
import { createControls, updateKeyHints } from './input/controls.js';
import { lang as coreLang } from './lang/index.js';
import { createEntityService } from './world/entity/entity-service.js';
import { createPluginHost, createPluginUrlLoader, normalizePluginsOption, normalizePluginUrlSpec } from './plugins.js';
import { VERSION_INFO } from './version.js';
import { createAssets } from './assets.js';
import { createShaders } from './shaders.js';
import { createFrameLoop } from './frame-loop.js';
import { createGraphicsSettings } from './graphics-settings.js';
import './reduced-motion.js';
import { createHitchLog } from './hitch-log.js';
import { createShaderReadiness, isDrawingInBackground } from './shader-readiness.js';
import { DEBUG_ENABLED } from './debug.js';
import { createPerformanceMonitor } from './performance-monitor.js';
import { prepareRoom } from './world/area-build.js';
import { createRenderQuality } from './render-quality.js';
import { createWaitingNotice } from './ui/waiting-notice.js';
import { createDialog } from './ui/dialog.js';
import { createFrame } from './ui/frame.js';
import { menuRoot, settingSections } from './ui/menu-tree.js';
import { createRadialMenu } from './ui/radial-menu.js';
import { buildControlsEditor, createSettings } from './ui/settings.js';
import { createToast } from './ui/toast.js';
import { createCreatorApi } from './creator-api.js';
import { resolveContainer } from './ui/container.js';

export function createMetaroom({
  title = '',
  help = null,
  locales = ['ja_jp', 'en_us'],
  lang = [],
  container,
  renderer: rendererOptions = {},
  background,
  autoHide,
  menu: menuOptions = {},
  keys = {},
  menuKey,
  helpKey = 'KeyH',
  assets: assetFiles = {},
  shaders: shaderFiles = {},
  settings: settingsOptions = {},
  plugins: pluginOptions = [],
  // 既定の明るさ（半球光＋平行光）。部屋側で照明を持つ場合は false
  lighting = true,
  viewDistance = 30,
  maxDelta = 0.05
} = {}) {
  if (!(Number.isFinite(viewDistance) && viewDistance > 0)) throw new TypeError('createMetaroom: viewDistance は0より大きい数（m）で指定してください');
  const lifecycleListeners = [];
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    lifecycleListeners.push(() => target.removeEventListener(type, handler, options));
  };
  let disposed = false;
  let loop = null;
  // URLプラグインの指定ミスは、画面を作る前に理由付きで知らせる
  if (
    pluginOptions &&
    !Array.isArray(pluginOptions) &&
    typeof pluginOptions === 'object' &&
    ('defaults' in pluginOptions || 'options' in pluginOptions)
  )
    throw new Error(
      'createMetaroom: plugins.defaults / plugins.options は script版だけの指定です' +
        '（Coreは既定プラグインを持ちません。プラグインは host.use で登録してください）'
    );
  if (menuKey !== undefined || menuOptions.button !== undefined || menuOptions.items !== undefined)
    throw new Error(
      'createMetaroom: menuKey / menu.button / menu.items は menu プラグインのオプションです' +
        '（menu({ key, buttonId, items })。script版の既定プラグインでは従来の指定も受け付ける）'
    );
  const { load: pluginUrls, exclude: excludedPlugins } = normalizePluginsOption(pluginOptions);
  for (const spec of pluginUrls) normalizePluginUrlSpec(spec);
  const canvasContainer = resolveContainer(container);

  // ---- 言語 ----
  const translator = createTranslator(localeFromLanguage(navigator.language, locales));
  const { t } = translator;
  const addLang = (table) => {
    for (const [name, entries] of Object.entries(table)) translator.add(name, entries);
  };
  for (const table of [coreLang, ...lang]) addLang(table);
  document.documentElement.lang = translator.locale.split('_')[0];

  // ---- プラグイン ----
  // 素材はプラグインの context.assets からも引ける。登録先 asset で URL を上書きできる
  const assets = {};
  const shaders = {};
  // プラグインの context には、下で作る画面の部品（dialog・modal・showToast・frame・scene など）も渡す。
  const services = { t, addLang, assets, shaders, version: VERSION_INFO };
  const host = createPluginHost(services, { exclude: excludedPlugins });
  Object.assign(assets, createAssets({ files: assetFiles, registries: host.registries }));
  const { hooks } = host;
  // シェーダーはプラグインの context.shaders からも引ける。登録先 shader と .vsh・.fsh で上書きできる
  Object.assign(shaders, createShaders({ files: shaderFiles, registries: host.registries, hooks }));

  // ---- 画面の枠・通知・ダイアログ ----
  const frame = createFrame({ title, help, autoHide, hooks, barLabel: t('metaroom.topBar.show') });
  const showToast = createToast(frame.toast);
  const dialog = createDialog({ t, hooks });
  // 画面（モニター・選択画面・パネルなど）を開いている間。ダイアログを開いている間も含む。
  // 開閉はフック modal:change（開いたか, ID）で知らせる。createPlayer は開いている間、部屋の操作を止める
  const openModals = new Set();
  const modal = {
    open(id = 'modal') {
      if (openModals.has(id)) return;
      openModals.add(id);
      hooks.emit('modal:change', true, id);
    },
    close(id = 'modal') {
      if (openModals.delete(id)) hooks.emit('modal:change', false, id);
    },
    isOpen: (id) => (id ? openModals.has(id) : openModals.size > 0 || dialog.isDialogOpen())
  };

  // ---- 描画 ----
  reflectAmbientOnMetal();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(background ?? (Number(lighting) >= 0.5 ? 0xe2e8f0 : 0x05070a));
  // 何も置かなくてもアバターや物が見える明るさ。照明を自分で持つ部屋は
  // createMetaroom({ lighting: false }) で切る。app.lights から後で調整もできる
  if (typeof lighting !== 'boolean' && !(Number.isFinite(lighting) && lighting >= 0))
    throw new TypeError('createMetaroom: lighting は true・false か、明るさの倍率（0以上の数）で指定してください');
  const brightness = Number(lighting);
  const lights = lighting
    ? {
        hemisphere: new THREE.HemisphereLight(0xffffff, 0x8f8a80, 1.9 * brightness),
        directional: new THREE.DirectionalLight(0xffffff, 1.6 * brightness)
      }
    : null;
  if (lights) {
    lights.directional.position.set(3, 6, 4);
    scene.add(lights.hemisphere, lights.directional);
  }
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.02, 30);
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
    ...rendererOptions
  });
  // 初めて使うときに GPU の返事を待つため、仕事が溜まる前に調べておく（結果は three.js が覚える）
  renderer.capabilities.getMaxAnisotropy();
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // シェーダーのエラーの確認は、初めて使うたびに GPU の返事を待って描画が止まるため、開発中だけ行う
  renderer.debug.checkShaderErrors = Boolean(import.meta.env?.DEV);
  const quality = createRenderQuality(renderer);
  const graphics = createGraphicsSettings({ renderer, camera, quality, hooks, t, viewDistance, onChange: () => loop?.wake() });
  canvasContainer.element.append(renderer.domElement);
  const fitWindow = () => {
    if (renderer.xr.isPresenting) return;
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    quality.apply();
    renderer.setSize(innerWidth, innerHeight);
  };
  listen(globalThis, 'resize', fitWindow);
  // three.js は VR を始める前の大きさへ戻すため、VR の間に変わった大きさを合わせる
  listen(renderer.xr, 'sessionend', fitWindow);

  // ---- キー操作・設定画面・アクションメニュー ----
  // 割り当てが変わると、フック keys:change でも知らせる（画面のキー表記の更新など）
  const controls = createControls({
    registries: host.registries,
    hooks,
    ...keys,
    onChange: (bindings) => {
      keys.onChange?.(bindings);
      hooks.emit('keys:change', bindings);
    }
  });
  // 画面のキー表記（data-binding・data-shortcut）は、割り当てが変わったときと写真モードの切り替えで更新する
  const refreshKeyHints = () => updateKeyHints(controls);
  hooks.on('keys:change', refreshKeyHints);
  hooks.on('photo:change', refreshKeyHints);
  // 写真は、負荷に合わせて下げた解像度では撮らない
  hooks.on('photo:change', (state) => quality.hold(state.active));
  queueMicrotask(refreshKeyHints);
  const settings = createSettings({
    sections: () => settingSections(host.settings, hooks),
    openDialog: (...args) => dialog.openDialog(...args),
    onDialogClose: (fn) => dialog.onDialogClose(fn),
    t
  });
  // menu: { label, canOpen(), onOpen(), onClose(relock), isMovementKey(code) }（放射メニューの土台の設定）
  const { label: menuLabel = t('metaroom.menu.title'), ...radialOptions } = menuOptions;
  const menu = createRadialMenu({
    root: menuRoot(host.menu, { label: menuLabel, hooks }),
    t,
    canOpen: () => !modal.isOpen() && hooks.check('menu:open'),
    onOpen() {
      const locked = Boolean(document.pointerLockElement);
      if (locked) document.exitPointerLock();
      return locked;
    },
    onClose: (relock) => {
      if (relock) hooks.emit('menu:relock');
    },
    isMovementKey: (code) => hooks.applyFilters('menu:movement-key', false, code),
    ...radialOptions
  });
  listen(globalThis, 'pointermove', (e) => {
    if (menu.state.open) menu.moveCursor(e);
  });
  host.registries.register('command', 'help', () => frame.toggleHelp());
  if (helpKey)
    host.registries.register('keybind', 'help', {
      key: helpKey,
      label: t('metaroom.help'),
      group: t('metaroom.keys.group.other')
    });
  const { keys: keySettings = true, quality: qualitySettings = true } = settingsOptions;
  if (qualitySettings) host.settings.add(graphics.section);
  if (keySettings)
    host.settings.add({
      id: 'keys',
      order: 40,
      label: t('metaroom.settings.keys'),
      icon: 'keyboard',
      build: ({ onDialogClose }) => buildControlsEditor(controls, { onDialogClose, showToast, t })
    });

  // ---- 引っかかりの防止と記録 ----
  const shownRooms = () =>
    host.registries.has('room')
      ? host.registries
          .of('room')
          .entries()
          .filter(([, room]) => room.group?.visible)
      : [];
  const readiness = createShaderReadiness({
    renderer,
    scene,
    // 表示している部屋の組み合わせと、その素材が届いたか。シェーダーが変わる設定（見た目など）は、フック render:key（書き換え）で加える
    key: () =>
      hooks.applyFilters(
        'render:key',
        shownRooms()
          .map(([id, room]) => id + Number(prepareRoom(room)))
          .join()
      ),
    loading: () => shownRooms().some(([, room]) => !prepareRoom(room)),
    others: () => (host.registries.has('room') ? host.registries.of('room').values() : []).map(({ group }) => group).filter((group) => group && !group.visible),
    // 待つ間は移動の入力を受け付けない。押し続けているキーで動き出せるよう、次のフレームへ進める
    onReady: () => loop.invalidate()
  });
  function prepareShaders(object) {
    const ticket = readiness.prepare(object);
    loop?.invalidate();
    return ticket;
  }
  // 影などの効果の内側、鏡の描画の外側で待つ
  hooks.filter('render:frame', readiness.wrap, { priority: -50 });
  hooks.on('player:render', readiness.arm, { priority: 100, active: () => readiness.waiting() });
  const waitingNotice = createWaitingNotice({ label: t('metaroom.preparing') });
  const hitchLog = createHitchLog({
    renderer,
    onHitch: (entry) => {
      hooks.emit('frame:hitch', entry);
      if (DEBUG_ENABLED) console.log('[hitch]', entry);
    }
  });

  // 重さの計測（?debug のときだけ）。debug プラグインが表示する
  let debugActive = DEBUG_ENABLED;
  const monitor = createPerformanceMonitor({
        renderer,
        place: () => host.plugins.get('portal')?.room?.() ?? shownRooms()[0]?.[0] ?? '',
        hitches: hitchLog.entries
      });
  monitor.setDetailedEnabled(debugActive);
  if (monitor) {
    services.measure = (name, run, label) => {
      const measured = monitor.measure(name, run, label);
      return function (...args) {
        return (debugActive ? measured : run).apply(this, args);
      };
    };
    hooks.setMeasure((owner, name, run) => {
      const measured = monitor.measure(owner, run, name);
      return function (...args) { return (debugActive ? measured : run).apply(this, args); };
    });
    hooks.filter('render:frame', (draw) => () => debugActive
      ? monitor.render(draw, { background: isDrawingInBackground() })
      : draw(), { priority: 1000 });
  }

  // ---- 毎フレーム ----
  loop = createFrameLoop({
    renderer, scene, camera, hooks, quality, graphics, modal, monitor, hitchLog, readiness, waitingNotice,
    showToast, listen, maxDelta, debugging: () => debugActive, isDisposed: () => disposed
  });
  const { invalidate, keepRendering, scheduleAt, scheduleIn, rendering } = loop;
  // 制作者向けの小さなAPI（objects.addBox 等。creator-api.js。音は audio プラグインの playSfx）。
  // app にもプラグインの context にも同じものを出す（objects 名前空間と直下の関数形の両方）
  const creator = createCreatorApi({ scene, hooks, registries: host.registries, assets, invalidate, camera, avatar: () => services.player?.group });
  // 参加者全員で共有する物（world/entity/）
  const entities = createEntityService({
    hooks, registries: host.registries, scene, camera: () => camera, t, invalidate, notify: showToast, player: () => services.player
  });
  Object.assign(services, {
    ...creator,
    entities,
    // 実体は担当ごとにまとめる。context直下には契約（登録・購読・言語など）だけを置く
    ui: { dialog, modal, showToast, frame },
    render: { scene, lights, camera, renderer, performance: monitor, rendering, prepareShaders },
    input: { controls },
    debug: { setActive: (value) => { debugActive = Boolean(value); monitor.setDetailedEnabled(debugActive); monitor.skip(); } },
    invalidate,
    keepRendering,
    scheduleAt,
    scheduleIn,
    // 以下はcontextへ出さない内部項目（plugins.jsが公開項目だけを選ぶ）
    settingsUi: settings,
    menuUi: menu
  });

  // URLで指定されたプラグイン。読み込みは非同期で、app.start() を待たせない。
  // 完了・失敗は app.pluginsReady で受け取る（待たない場合も失敗はコンソールに出る）
  const pluginUrlLoader = createPluginUrlLoader(host, { isDisposed: () => disposed });
  const pluginsReady = pluginUrlLoader
    .loadPlugins(pluginUrls)
    .then((results) => results.map((result) => result.id));
  pluginsReady.catch((error) => console.error('[metaroom] plugin load failed', error));

  // 部屋を *setup で少しずつ組み立てている間は、「読み込み中」を出し、組み上がってから始める
  let startWith = null; // 待っている間に渡された update。待っていなければ null
  let noticeTimer = null;
  function start(update = () => {}) {
    if (disposed || !host.building) return loop.start(update);
    startWith = update;
    if (noticeTimer !== null) return;
    noticeTimer = setInterval(() => waitingNotice.update(host.building), 100);
    host.built().then(() => {
      clearInterval(noticeTimer);
      noticeTimer = null;
      if (startWith && !disposed) loop.start(startWith);
      else waitingNotice.update(false);
      startWith = null;
    });
  }

  const metaroom = {
    // 版情報 { version, commit }。config としても同じものが見える
    version: VERSION_INFO.version,
    commit: VERSION_INFO.commit,
    config: VERSION_INFO,
    translator,
    t,
    addLang,
    host,
    hooks,
    // URLのプラグインを読み込む。同じURLは1回だけ読み、{ id, url, api } を返す
    loadPlugin: (url, options) => pluginUrlLoader.loadPlugin(url, options),
    loadPlugins: (specs) => pluginUrlLoader.loadPlugins(specs),
    pluginsReady,
    excludedPlugins: host.excludedPlugins,
    frame,
    showToast,
    dialog,
    modal,
    scene,
    lights,
    camera,
    renderer,
    quality,
    renderDistance: graphics.renderDistance,
    frameRate: graphics.frameRate,
    brightness: graphics.brightness,
    renderScheduler: loop.renderScheduler,
    rendering,
    invalidate,
    keepRendering,
    scheduleAt,
    scheduleIn,
    entities,
    // 物を置く（creator-api.js）。Three.js を直接触る代わりの入口
    ...creator,
    assets,
    shaders,
    controls,
    settings,
    menu,
    timer: loop.timer,
    hitches: hitchLog.entries,
    performance: monitor,
    setDebugActive(value) { debugActive = Boolean(value); monitor.setDetailedEnabled(debugActive); monitor.skip(); },
    // シェーダーなどが揃うのを待って、前の画面のままにしているか
    isPreparing: () => host.building || readiness.waiting(),
    // 物を見せる前に、シェーダーを裏で用意する。{ ready, done }（done は Promise）を返す
    prepareShaders,
    start,
    onUpdate: loop.onUpdate,
    stop() {
      if (disposed) return false;
      startWith = null;
      loop.stop();
      return true;
    },
    dispose() {
      if (disposed) return false;
      disposed = true;
      const failures = [];
      const attempt = (fn) => {
        try { fn(); } catch (error) { failures.push(error); }
      };
      loop.stop();
      // Close transient UI while Plugin callbacks are still available.
      attempt(() => menu.dispose?.());
      attempt(() => dialog.closeDialog());
      // Stop Player-owned background work before its Room / Plugin dependencies are unloaded.
      attempt(() => services.player?.stopPresentationActivity?.());
      attempt(() => services.player?.stopRoomWarmup?.());
      // Unload Plugins before the remaining Player resources: multiplayer and other consumers may still use Player APIs.
      attempt(() => host.dispose?.());
      // Player owns its input devices, Avatar resources and local scene group.
      attempt(() => services.player?.dispose?.());
      const xrSession = renderer.xr.getSession?.();
      if (xrSession) {
        try {
          xrSession.end()?.catch((error) => console.warn('XR session end failed', error));
        } catch (error) {
          failures.push(error);
        }
      }
      attempt(() => showToast.dispose?.());
      attempt(() => waitingNotice.dispose?.());
      loop.renderScheduler.dispose();
      for (const remove of lifecycleListeners.splice(0).reverse()) attempt(remove);
      attempt(() => frame.dispose?.());
      attempt(() => dialog.element.remove());
      attempt(() => renderer.domElement.remove());
      attempt(() => canvasContainer.dispose());
      attempt(() => renderer.dispose());
      if (failures.length) throw new AggregateError(failures, 'Metaroom app disposal was incomplete');
      return true;
    },
    // プラグインの context に機能を追加する（createPlayer が player を渡すなど）。
    // 既存の公開項目を黙って上書きしない。nullを渡すと取り下げになる
    provide: (name, value) => {
      if (typeof name !== 'string' || !name) throw new Error('provide: name が必要です');
      if (value != null && services[name] != null && services[name] !== value)
        throw new Error(`provide: ${name} はすでに提供されています`);
      services[name] = value;
    }
  };
  return metaroom;
}
