// metaroom のアプリの土台。言語・プラグインのホスト・描画・画面の枠・ダイアログ・通知・キー操作・設定画面・
// アクションメニュー・毎フレームの処理をまとめて作る。部屋・物・プラグインはアプリが登録する。
//
//   const app = createMetaroom({ title, help, locales, lang, container, renderer, background, menu })
//     title: 上部のバーのアプリ名 / help: 操作ガイド（文字列はテキスト。書式付きは Node または関数）
//     locales: 使う言語（既定 ['ja_jp', 'en_us']）/ lang: 追加する文字列の表の配列（{ ja_jp: {...}, en_us: {...} }）
//     container: 描画先の要素の id か要素（既定 'canvas-container'。既定の要素がなければ作る）
//     renderer: WebGLRenderer の追加の設定 / background: 背景色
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
import { Timer } from 'three/addons/misc/Timer.js';
import { createTranslator, localeFromLanguage } from './i18n.js';
import { createControls, updateKeyHints } from './input/controls.js';
import { lang as coreLang } from './lang/index.js';
import { createEntityService } from './world/entity/entity-service.js';
import { createPluginHost, createPluginUrlLoader, normalizePluginsOption, normalizePluginUrlSpec } from './plugins.js';
import { VERSION_INFO } from './version.js';
import { createCanvasTextureRecovery } from './canvas-texture.js';
import { createAssets } from './assets.js';
import { createShaders } from './shaders.js';
import { createRenderPacer, RATES } from './render-pacing.js';
import { createRenderScheduler } from './render-scheduler.js';
import { createRenderLoop } from './render-loop.js';
import { createSimulationClock } from './simulation-clock.js';
import { loadPref, savePref } from './prefs.js';
import './reduced-motion.js';
import { createHitchLog } from './hitch-log.js';
import { createShaderReadiness, isDrawingInBackground } from './shader-readiness.js';
import { DEBUG_ENABLED } from './debug.js';
import { createPerformanceMonitor } from './performance-monitor.js';
import { prepareRoom } from './world/area-build.js';
import { createRenderQuality, RENDER_QUALITY_LEVELS } from './render-quality.js';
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
  background = 0xe2e8f0,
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
  maxDelta = 0.05
} = {}) {
  const lifecycleListeners = [];
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    lifecycleListeners.push(() => target.removeEventListener(type, handler, options));
  };
  let disposed = false;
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
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(background);
  // 何も置かなくてもアバターや物が見える明るさ。照明を自分で持つ部屋は
  // createMetaroom({ lighting: false }) で切る。app.lights から後で調整もできる
  const lights = lighting
    ? {
        hemisphere: new THREE.HemisphereLight(0xffffff, 0x64748b, 1.9),
        directional: new THREE.DirectionalLight(0xffffff, 1.6)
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
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // シェーダーのエラーの確認は、初めて使うたびに GPU の返事を待って描画が止まるため、開発中だけ行う
  renderer.debug.checkShaderErrors = Boolean(import.meta.env?.DEV);
  const quality = createRenderQuality(renderer);
  // 描画距離（カメラから何 m 先まで描くか）。部屋の標準の距離に、設定（render-distance に保存する）の倍率を掛ける
  const RENDER_DISTANCES = { near: 0.5, standard: 1, far: 2, max: 4 };
  const STANDARD_DISTANCE = 30;
  const renderDistance = {
    value: loadPref('render-distance', 'standard', (v) => Object.hasOwn(RENDER_DISTANCES, v), { share: 'render-distance' }),
    set(v) {
      if (!Object.hasOwn(RENDER_DISTANCES, v)) return;
      this.value = v;
      savePref('render-distance', v);
      this.apply();
    },
    // 今いる部屋の標準の距離。省略すると既定に戻す
    standard: STANDARD_DISTANCE,
    apply(standard = this.standard) {
      this.standard = standard;
      const far = standard * RENDER_DISTANCES[this.value];
      if (camera.far === far) return;
      camera.far = far;
      camera.updateProjectionMatrix();
    },
    useRoom(room) {
      this.apply(room?.viewDistance ?? STANDARD_DISTANCE);
    }
  };
  renderDistance.apply();
  // 最大フレームレート。auto は画面の動きに合わせて間引き、unlimited は間引かない
  const FRAME_RATES = ['auto', '30', '60', 'unlimited'];
  const frameRate = {
    value: loadPref('frame-rate', 'auto', (v) => FRAME_RATES.includes(v), { share: 'frame-rate' }),
    set(v) {
      if (!FRAME_RATES.includes(v)) return;
      this.value = v;
      savePref('frame-rate', v);
    }
  };
  // オンデマンド描画は既定で有効
  const onDemandRendering = {
    value: loadPref('on-demand-rendering', true, (v) => typeof v === 'boolean'),
    set(v) {
      this.value = Boolean(v);
      savePref('on-demand-rendering', this.value);
      renderLoop?.wake();
    }
  };
  // 画面の明るさ。描画した画像に CSS のフィルターを掛ける
  const brightness = {
    value: loadPref('brightness', 1, (v) => Number.isFinite(v) && v >= 0.5 && v <= 1.8, { share: 'brightness' }),
    set(v) {
      v = Math.round(Math.max(0.5, Math.min(1.8, Number(v) || 1)) * 100) / 100;
      this.value = v;
      savePref('brightness', v);
      renderer.domElement.style.filter = v === 1 ? '' : `brightness(${v})`;
    }
  };
  brightness.set(brightness.value);
  canvasContainer.element.append(renderer.domElement);
  listen(globalThis, 'resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    quality.apply();
    renderer.setSize(innerWidth, innerHeight);
  });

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
  if (qualitySettings)
    host.settings.add({
      id: 'quality',
      order: 10,
      label: t('metaroom.settings.graphics'),
      icon: 'display',
      // プラグインはフック settings:quality で項目を加えられる
      items: () => hooks.applyFilters('settings:quality', [
        {
          type: 'select',
          label: t('metaroom.settings.quality'),
          options: Object.fromEntries(RENDER_QUALITY_LEVELS.map((q) => [q, t(`metaroom.settings.quality.${q}`)])),
          value: () => quality.state.quality,
          set: (v) => quality.set(v)
        },
        {
          type: 'select',
          label: t('metaroom.settings.distance'),
          options: Object.fromEntries(Object.keys(RENDER_DISTANCES).map((d) => [d, t(`metaroom.settings.distance.${d}`)])),
          value: () => renderDistance.value,
          set: (v) => renderDistance.set(v)
        },
        {
          type: 'select',
          label: t('metaroom.settings.frameRate'),
          options: Object.fromEntries(FRAME_RATES.map((r) => [r, t(`metaroom.settings.frameRate.${r}`)])),
          value: () => frameRate.value,
          set: (v) => frameRate.set(v)
        },
        {
          type: 'toggle',
          label: t('metaroom.settings.onDemandRendering'),
          note: t('metaroom.settings.onDemandRenderingNote'),
          value: () => onDemandRendering.value,
          set: (v) => onDemandRendering.set(v)
        },
        {
          type: 'range',
          label: t('metaroom.settings.brightness'),
          min: 0.5,
          max: 1.8,
          step: 0.05,
          value: () => brightness.value,
          set: (v) => brightness.set(v),
          format: (v) => `${Math.round(v * 100)}%`
        }
      ])
    });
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
    // 待つ間は移動の入力を受け付けない。押し続けているキーで動き出せるよう、次のフレームへ進める
    onReady: () => renderScheduler.invalidate()
  });
  // 影などの効果の内側、鏡の描画の外側で待つ
  hooks.filter('render:frame', readiness.wrap, { priority: -50 });
  hooks.on('player:render', readiness.arm, { priority: 100, active: () => readiness.waiting() });
  const waitingNotice = createWaitingNotice({ label: t('metaroom.preparing') });
  const hitchLog = createHitchLog({
    info: renderer.info,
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
  const timer = new Timer();
  const pacer = createRenderPacer();
  let renderLoop = null;
  const renderScheduler = createRenderScheduler({
    onInvalidate: () => {
      pacer.touch(performance.now());
      renderLoop?.wake();
    }
  });
  const invalidate = () => renderScheduler.invalidate();
  const keepRendering = (reason) => renderScheduler.keepRendering(reason);
  const scheduleAt = (time, reason) => renderScheduler.scheduleAt(time, reason);
  const scheduleIn = (delay, reason) => renderScheduler.scheduleIn(delay, reason);
  const emitSimulationTick = monitor.measure('core', (dt, info) => hooks.emit('simulation:tick', dt, info), 'simulation:tick');
  const simulation = createSimulationClock((dt, info) => debugActive ? emitSimulationTick(dt, info) : hooks.emit('simulation:tick', dt, info));
  const textureRecovery = createCanvasTextureRecovery(scene);
  let contextLost = false;
  function resumePresentation() {
    if (disposed) return;
    simulation.wake();
    renderScheduler.invalidate();
    timer.reset();
    quality.update(null);
    pacer.touch(performance.now());
    hitchLog.skip();
    monitor?.skip();
    textureRecovery.request();
  }
  listen(document, 'visibilitychange', () => {
    if (!document.hidden) resumePresentation();
    else {
      simulation.wake();
      renderLoop?.sleep();
    }
  });
  listen(globalThis, 'pageshow', event => { if (event.persisted) resumePresentation(); });
  listen(renderer.domElement, 'webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    renderLoop?.sleep();
  });
  listen(renderer.domElement, 'webglcontextrestored', () => {
    contextLost = false;
    readiness.invalidate();
    resumePresentation();
  });
  for (const event of [
    'pointerdown', 'pointermove', 'pointerup', 'mousemove', 'wheel',
    'keydown', 'keyup', 'touchstart', 'touchmove', 'touchend', 'touchcancel',
    'resize', 'gamepadconnected', 'gamepaddisconnected'
  ])
    listen(globalThis, event, invalidate, { capture: true, passive: true });
  listen(globalThis, 'blur', invalidate);
  let renderUpdate = () => {};
  const updateHandlers = new Set();
  // 毎フレームの更新を登録する（createPlayer の autoUpdate など）。
  // app.start(update) の update の後に呼ばれ、戻り値 {camera, rendered} は描画に使われる。
  const measuredRenderUpdate = monitor.measure('core', (dt) => renderUpdate(dt), 'app.update');
  const measuredUpdateHandlers = monitor.measure('core', (dt, accept) => {
    for (const handler of [...updateHandlers]) accept(handler(dt));
  }, 'app.onUpdate');
  function onUpdate(handler) {
    if (typeof handler !== 'function')
      throw new Error('app.onUpdate: a function (dt) => {} is required');
    updateHandlers.add(handler);
    return () => updateHandlers.delete(handler);
  }

  function step(time, rate) {
    renderScheduler.consume();
    textureRecovery.update();
    timer.update(time);
    // 間引いている間の間隔は、GPU の負荷の判断に使わない
    quality.update(rate < RATES.active ? null : time);
    const rawDelta = timer.getDelta();
    const deltaLimit = Number.isFinite(rate) && rate > 0 ? Math.max(maxDelta, 1.5 / rate) : maxDelta;
    // A bad clock sample must never propagate NaN/Infinity into frame hooks or Three.js transforms.
    const dt = Number.isFinite(rawDelta) && rawDelta >= 0 && Number.isFinite(deltaLimit) && deltaLimit > 0
      ? Math.min(rawDelta, deltaLimit)
      : 0;
    // update の戻り値: true は描画済み。{ camera, rendered } は使ったカメラと、描画済みかどうか
    let result;
    let rendered = false;
    try {
      result = debugActive ? measuredRenderUpdate(dt) : renderUpdate(dt);
      if (debugActive) measuredUpdateHandlers(dt, (next) => { if (next) result = next; });
      else for (const handler of [...updateHandlers]) {
        const next = handler(dt);
        if (next) result = next;
      }
      rendered = result === true || result?.rendered === true;
    } catch (error) {
      // 1つの更新処理の例外で画面全体が真っ暗にならないよう、理由を出して
      // 素のシーンだけでも描く。同じ例外は繰り返し出さない。
      const message = error?.message ?? String(error);
      if (message !== step.lastError) {
        step.lastError = message;
        console.error('[metaroom] frame update failed:', error);
        showToast?.(message);
      }
    }
    const view = result?.camera ?? camera;
    pacer.watch(view.matrixWorld.elements, time);
    try {
      hooks.emit('frame', dt, view);
    } catch (error) {
      console.error('[metaroom] frame hook failed:', error);
    }
    if (!rendered) {
      readiness.arm();
      hooks.applyFilters('render:frame', () => renderer.render(scene, view), view)();
    }
    waitingNotice.update(readiness.waiting());
  }

  function onRenderFrame(time) {
    if (contextLost || (document.hidden && !renderer.xr.isPresenting)) {
      renderLoop.sleep();
      return;
    }
    let rate = Infinity;
    if (!renderer.xr.isPresenting) {
      if (frameRate.value === 'auto' && quality.state.quality !== 'high')
        rate = hooks.applyFilters('render:rate', pacer.rate(time, {
          paused: modal.isOpen(),
          idleDisabled: !onDemandRendering.value || renderScheduler.activeLeaseCount > 0
        }));
      else if (frameRate.value !== 'unlimited' && frameRate.value !== 'auto') {
        const cap = Number(frameRate.value);
        rate = Math.min(cap, hooks.applyFilters('render:rate', pacer.rate(time, {
          paused: modal.isOpen(),
          idleDisabled: !onDemandRendering.value || renderScheduler.activeLeaseCount > 0
        })));
      }
      if (rate < Infinity && !pacer.due(time, rate)) return;
    }
    const paced = rate < RATES.active;
    const run = () => step(time, rate);
    hitchLog.measure(debugActive && monitor ? () => monitor.frame(run, { paced }) : run, { paced });
  }

  const continuousHookNames = ['frame', 'player:before-update', 'player:update', 'player:render'];
  const activeContinuousHooks = () =>
    continuousHookNames.filter(name => hooks.needsContinuous(name));
  const activeContinuousHookDetails = () =>
    continuousHookNames.flatMap(name =>
      hooks.continuousListeners(name).map(({ owner, legacy, error }) => ({
        name, owner, legacy, error: Boolean(error)
      }))
    );
  function shouldContinueRendering() {
    return renderScheduler.needsFrame ||
      readiness.waiting() ||
      waitingNotice.visible() || // 表示を消すフレームまで続ける
      !onDemandRendering.value ||
      renderer.xr.isPresenting ||
      activeContinuousHooks().length > 0;
  }

  renderLoop = createRenderLoop({
    setAnimationLoop: (callback) => renderer.setAnimationLoop(callback),
    onFrame: onRenderFrame,
    shouldContinue: shouldContinueRendering
  });
  listen(renderer.xr, 'sessionstart', () => renderLoop?.wake());
  listen(renderer.xr, 'sessionend', resumePresentation);

  function start(update = () => {}) {
    if (disposed) throw new Error('Cannot start a disposed Metaroom app');
    renderUpdate = update;
    simulation.start();
    renderLoop.start();
  }

  const metaroomRendering = () => ({
    get running() { return renderLoop?.running ?? false; },
    get requested() { return renderScheduler.requested; },
    get activeReasons() { return renderScheduler.activeReasons; },
    get scheduledReasons() { return renderScheduler.scheduledReasons; },
    get activeHooks() { return activeContinuousHooks(); },
    get activeHookDetails() { return activeContinuousHookDetails(); }
  });
  // 制作者向けの小さなAPI（objects.addBox 等。creator-api.js。音は audio プラグインの playSfx）。
  // app にもプラグインの context にも同じものを出す（objects 名前空間と直下の関数形の両方）
  const creator = createCreatorApi({ scene, hooks, registries: host.registries, invalidate });
  // 参加者全員で共有する物（world/entity/）
  const entities = createEntityService({
    hooks, registries: host.registries, scene, t, invalidate, notify: showToast, player: () => services.player
  });
  Object.assign(services, {
    ...creator,
    entities,
    // 実体は担当ごとにまとめる。context直下には契約（登録・購読・言語など）だけを置く
    ui: { dialog, modal, showToast, frame },
    render: { scene, lights, camera, renderer, performance: monitor, rendering: metaroomRendering() },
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
    renderDistance,
    frameRate,
    brightness,
    renderScheduler,
    rendering: {
      get running() { return renderLoop?.running ?? false; },
      get requested() { return renderScheduler.requested; },
      get activeReasons() { return renderScheduler.activeReasons; },
      get scheduledReasons() { return renderScheduler.scheduledReasons; },
      get activeHooks() { return activeContinuousHooks(); },
      get activeHookDetails() { return activeContinuousHookDetails(); }
    },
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
    timer,
    hitches: hitchLog.entries,
    performance: monitor,
    setDebugActive(value) { debugActive = Boolean(value); monitor.setDetailedEnabled(debugActive); monitor.skip(); },
    // シェーダーなどが揃うのを待って、前の画面のままにしているか
    isPreparing: readiness.waiting,
    start,
    onUpdate,
    stop() {
      if (disposed) return false;
      simulation.stop();
      renderLoop.stop();
      return true;
    },
    dispose() {
      if (disposed) return false;
      disposed = true;
      const failures = [];
      const attempt = (fn) => {
        try { fn(); } catch (error) { failures.push(error); }
      };
      simulation.stop();
      renderLoop.stop();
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
      renderScheduler.dispose();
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
