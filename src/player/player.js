// プレイヤー（自分のアバターと、移動・座る・視点・写真・入力）をまとめて作る。
// createMetaroom の戻り値 app を受け取り、各部品（createAvatarLoader・createMovement・createSitting・
// createViewCamera・createLookInput・createTouchUi・createKeyboardInput・createJoystick・createPhotoMode・
// createFaceTracking）を組み合わせる。部品ごとのオプションは、同じ名前のオプションで上書きできる。
//
//   const player = createPlayer(app, { world, seats, bounds, ceiling });
//   app.start(); // 毎フレームの更新（autoUpdate）とタッチ操作要素（touchControls）は既定でオン。
//   // 自分で app.start((dt) => player.update(dt)) と渡す場合は autoUpdate: false にする（二重更新になる）
//
// 操作は command・keybind のレジストリに登録する（commands: false で登録しない）。
// 設定画面には「表示」「アバター」の項目を加える（settings: false で加えない）。
import * as THREE from 'three';
import { compileObjects } from '../shader-readiness.js';
import { compileShadows, resetLights } from '../shader-warmup.js';
import { setFaceTrackingWeights } from '@metaroom/avatar/avatar-expression-state.js';
import { createAvatarLoader } from '../plugins/avatar-loader/loader.js';
import { updateBrowOverlays } from '../avatar/brow-overlay.js';
import { createFaceTracking } from '../avatar/face-tracking.js';
import { createFirstPersonArms } from '../avatar/first-person.js';
import { createFacePreview } from './face-preview.js';
import { AVATAR_ACTION_IDS, createAvatarActions } from '../avatar/actions.js';
import { AvatarController } from '../avatar/avatar-controller.js';
import {
  applyBodyPose,
  applyEmoteAim,
  clampHeadLook,
  createTrackedHands,
  headLookToward,
  rigHipY,
  setTrackedHands,
  stopEmote
} from '../avatar/pose.js';
import { createKeyboardInput } from '../input/keyboard.js';
import { matchesBinding } from '../input/key-bindings.js';
import { createKeyboardLock, createLookInput, createTouchUi } from '../input/look.js';
import { createJoystick } from '../input/touch.js';
import { ensureTouchControls } from '../input/touch-controls.js';
import { createAppearanceProvider } from '../avatar/appearance-model.js';
import { loadPref, savePref } from '../prefs.js';
import { AvatarEntity } from './avatar-entity.js';
import { resolveAvatarPush } from './avatar-push.js';
import { createCharacter } from './character.js';
import { createSpatialQuery, withColliderSupports } from './spatial.js';
import { createPhotoMode } from './photo.js';
import { bindPlayerInput, showCrouchButton, showProneButton } from './player-input.js';
import { createPlayerInteraction } from './player-interaction.js';
import { registerPlayerMenu } from './player-menu.js';
import { registerPlayerSettings } from './player-settings.js';
import { createInputModes } from './input-modes.js';
import { createRoomWarmup } from '../world/area-warmup.js';
import { createRooms } from '../world/areas.js';
import { createRoomCameraCutaway } from '../world/camera-cutaway.js';
import { createHeldAim } from './held-aim.js';
import { avatarPartPosition, VIEW, createViewCamera } from './view-camera.js';

// 既定のキー割り当て。[キー, 言語のキー, グループ]
const KEYBINDS = {
  forward: ['KeyW', 'forward', 'move'],
  backward: ['KeyS', 'backward', 'move'],
  left: ['KeyA', 'left', 'move'],
  right: ['KeyD', 'right', 'move'],
  sprint: ['Shift', 'sprint', 'move'],
  sneak: ['KeyC', 'sneak', 'move'],
  crouch: ['Control', 'crouch', 'move'],
  jump: ['Space', 'jump', 'move'],
  sit: ['KeyX', 'sit', 'posture'],
  prone: ['KeyZ', 'prone', 'posture'],
  cycleView: ['KeyV', 'cycleView', 'view'],
  firstView: ['Digit1', 'firstView', 'view'],
  secondView: ['Digit2', 'secondView', 'view'],
  thirdView: ['Digit3', 'thirdView', 'view'],
  photo: ['KeyP', 'photo', 'view'],
  photoAvatar: ['Alt', 'photoAvatar', 'view'],
  brow: ['KeyB', 'brow', 'view'],
  interact: ['KeyE', 'interact', 'action'],
  interactNext: ['KeyQ', 'interactNext', 'action'],
  heldUp: ['KeyI', 'heldUp', 'held'],
  heldDown: ['KeyK', 'heldDown', 'held'],
  heldLeft: ['KeyJ', 'heldLeft', 'held'],
  heldRight: ['KeyL', 'heldRight', 'held'],
  heldTiltLeft: ['KeyU', 'heldTiltLeft', 'held'],
  heldTiltRight: ['KeyO', 'heldTiltRight', 'held']
};

export function createPlayer(
  app,
  {
    spawn = [0, 0, 0],
    radius = 0.25,
    ceiling = Infinity,
    world,
    seats = () => [],
    // 写真のカメラとカメラ全体を収める範囲 { minX, maxX, minZ, maxZ }
    bounds: boundsOption,
    // カメラの位置を収める処理。省略すると bounds の少し内側と、床から天井の間に収める
    clampCamera,
    // 設定の保存名の前に付ける文字列
    prefPrefix = '',
    // 部屋の操作を止める間（ダイアログ・メニューなど）は true を返す
    blocked = () => false,
    keys = {},
    commands = true,
    settings = true,
    settingsOrder = 20,
    // アクションメニューに標準の項目（表情・エモート・速度・視点・アバター・座る）を登録するか
    menu = true,
    // キー・Esc・右クリック・タッチのボタン・照準の処理を行うか（false で行わない）。{ crosshair, touchButtons }
    input: inputOptions = {},
    // 操作の案内・実行・自動接近（false で行わない）。{ button, standButton, reach, seatedReach, approachRange, seats }
    interaction: interactionOptions = {},
    joystick: joystickOption,
    // スマホ用スティックとタッチボタンの要素が無ければ作る（HTMLに書く代わり）。
    // 既定オン。HTMLに同じidの要素があればそれを使い、要らなければ false
    touchControls = true,
    // 毎フレームの更新を app に登録し、描画ループも始める（既定オン）。
    // app.start() は後から呼んでもよい（途中で例外が出ても真っ暗にならない）。
    // 自分で app.start((dt) => player.update(dt)) と渡す場合は false にする（二重更新になる）
    autoUpdate = true,
    // 視点回転の感度の倍率（0.2〜3、既定 1）。ユーザーが設定画面で変えた保存値があればそちら優先。
    // look: { sensitivity } でも同じ（両方書いたら lookSensitivity を使う）
    lookSensitivity,
    avatar: avatarOptions = {},
    movement: movementOptions = {},
    sitting: sittingOptions = {},
    view: viewOptions = {},
    look: lookOptions = {},
    keyboard: keyboardOptions = {},
    photo: photoOptions = {},
    faceTracking: faceTrackingOptions = {},
    pose: poseOptions = {},
    // 1人称の腕の表示の既定
    showArms = true
  } = {}
) {
  const { t, scene, camera, renderer, host, hooks, showToast, controls } = app;
  const pref = (key) => prefPrefix + key;
  const lifecycleListeners = [];
  const hookDisposers = [];
  const registrationDisposers = [];
  let disposePlayerMenu = null;
  let disposePlayerSettings = null;
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    lifecycleListeners.push(() => target.removeEventListener(type, handler, options));
  };
  let disposed = false;
  let heldItem = null;
  const handItems = {
    available: id => heldItem === null || heldItem === id,
    claim(id) {
      if (!this.available(id)) return false;
      heldItem = id;
      return true;
    },
    release(id) { if (heldItem === id) heldItem = null; },
    current: () => heldItem
  };
  const isBlocked = () => app.modal.isOpen() || blocked();

  const touchControlElements = touchControls ? ensureTouchControls(t) : null;
  const joystickElements = joystickOption ?? {
    base: touchControlElements?.base ?? document.getElementById('joystick-base'),
    knob: touchControlElements?.knob ?? document.getElementById('joystick-knob')
  };

  // ---- 部屋 ----
  // 登録先 room の部屋の範囲に収める。今いる部屋は portal プラグインがあればその部屋、なければ最初の部屋
  const portal = () => host.plugins.get('portal');
  const rooms = createRooms(host, {
    current: () => portal()?.room(),
    next: () => portal()?.current()?.to ?? portal()?.room()
  });
  const roomCameraCutaway = createRoomCameraCutaway();
  // アバターの復元・初期化中は、別部屋の先行準備を重ねない。
  // createPlayer の初期化後に update() が呼ばれるため、遅延参照で読み込み状態を確認できる。
  let avatar = null;
  const roomWarmup = createRoomWarmup({
    renderer,
    scene,
    camera,
    rooms: host.registries.of('room'),
    currentId: rooms.currentId,
    // ポータルがある場合は、現在地から直接つながる部屋を入口の近い順に準備する。
    // ポータル機能がない環境では null を返し、従来の登録順を維持する。
    neighbors: (id) => {
      const api = portal();
      if (!api) return null;
      const linked = api
        .list()
        .filter(({ rooms: connected }) => connected?.includes(id))
        .map((entry) => ({ room: entry.rooms.find((other) => other !== id), distance: api.distanceTo(entry.id) }))
        .filter(({ room }) => room != null)
        .sort((a, b) => a.distance - b.distance);
      return [...new Set(linked.map(({ room }) => room))];
    },
    busy: () =>
      Boolean(portal()?.current()) ||
      app.isPreparing() ||
      Boolean(avatar?.isLoading()) ||
      recentlyHitched(),
    wrap: (draw) => hooks.applyFilters('render:frame', draw, camera)
  });
  // 直近で大きなフレーム停止があれば、バックグラウンド準備を一時停止する。
  // シェーダー準備自身がヒッチを起こした場合も、連続して処理を積み重ねない。
  const recentlyHitched = () => {
    const latest = app.hitches?.().at(-1);
    return Boolean(latest && performance.now() - latest.at < 2000);
  };
  const bounds = boundsOption ?? (() => rooms.bounds());

  // ---- プレイヤーとアバター ----
  const group = new THREE.Group();
  group.position.set(...spawn);
  scene.add(group);
  avatar = createAvatarLoader({
    scene,
    camera,
    renderer,
    parent: group,
    t,
    showToast,
    choiceKey: pref('default-avatar'),
    heightScaleKey: pref('avatar-height-scale'),
    // 標準アバターのカスタマイズは、プラグイン（avatar-customize）がフックで設定を渡し、変更を保存する
    // カスタマイズプラグインが無くても、モデル定義の初期の衣装だけは適用する
    // （URLだけ指定したときに全衣装が重なって出ないように）。avatar.appearance で上書き可
    appearance: () =>
      hooks.applyFilters('avatar:appearance', null) ??
      createAppearanceProvider(() => app.invalidate?.()),
    customValue: (id) => hooks.applyFilters('avatar:custom', null, id),
    onCustomize: (id, value) => hooks.emit('avatar:customize', id, value),
    // 影や画面全体の効果が変えるライトの設定もシェーダーの一部のため、実際の描画と同じフックを通して準備する
    compile: (objects, root) => {
      let shadows = null;
      hooks.applyFilters(
        'render:frame',
        () => {
          compileObjects(renderer, scene, camera, objects);
          if (root && renderer.shadowMap.enabled) shadows = compileShadows(renderer, scene, camera, root);
          // ここで描くと、作り始めたシェーダーの完成を待って画面が止まる
          resetLights(renderer, scene, camera);
        },
        camera
      )();
      return shadows;
    },
    ...avatarOptions,
    onChange: (state) => {
      avatarOptions.onChange?.(state);
      hooks.emit('avatar:change', state);
    }
  });

  // 標準アバター（avatar.defaultModels）の読み込みと保管アバターの復元は自動で始める。
  // avatar: { restore: false } で止めて、player.avatar.restore() を自分で呼ぶ形にもできる
  if (avatarOptions.restore !== false) void avatar.restore();

  // ---- キー入力 ----
  if (commands) {
    for (const [id, [key, label, keyGroup]] of Object.entries(KEYBINDS)) {
      if (host.registries.of('keybind').has(id) || keys[id] === null) continue;
      if (interactionOptions === false && keyGroup === 'action') continue;
      // keys[id] はキーの文字列か { key, label, group }（省略した値は既定のまま）
      const custom = typeof keys[id] === 'string' ? { key: keys[id] } : (keys[id] ?? {});
      registrationDisposers.push(host.registries.register('keybind', id, {
        key: key,
        label: t(`metaroom.player.keys.${label}`),
        group: t(`metaroom.player.keys.group.${keyGroup}`),
        ...custom
      }));
    }
  }
  // keys に既定にない ID を { key, label, group } で渡すと、そのキー操作も登録する（crouch など、既定でキーのない操作）
  if (commands)
    for (const [id, value] of Object.entries(keys))
      if (!(id in KEYBINDS) && value?.key && !host.registries.of('keybind').has(id))
        registrationDisposers.push(host.registries.register('keybind', id, { group: t('metaroom.keys.group.other'), ...value }));
  const { bindings } = controls;
  // 2回押しで走るキーは、1人称では前だけ、ほかの視点ではどの方向でもよい（体が進む向きへ回るため）。
  // 走るキー（Ctrl など）は、写真モード以外ではブラウザーの既定の動作を止める
  const keyboard = createKeyboardInput({
    bindings,
    canPress: () => !isBlocked(),
    sprintTapActions: () => (firstPerson() ? ['forward'] : ['forward', 'backward', 'left', 'right']),
    preventDefault: (e) => !photo.state.active && matchesBinding(e.code, bindings.sprint),
    ...keyboardOptions
  });
  // ダイアログを開くと keyup が届かず、押したままの扱いになるため、すべて離した扱いにする
  hookDisposers.push(hooks.on('dialog:open', () => keyboard.releaseKeys()));
  let heldHintShown = false;
  const heldAim = createHeldAim({
    current: handItems.current,
    pressed: keyboard.bindingHeld,
    // 初めて物を持ったときに、向きを変えるキーを知らせる
    onPick() {
      if ((heldHintShown && !heldAim.manualActive()) || !commands || document.body.classList.contains('touch-ui')) return;
      heldHintShown = true;
      const keyOf = (...ids) => ids.map(controls.keyLabel).join('/');
      showToast(t('metaroom.player.heldHint', { turn: keyOf('heldUp', 'heldLeft', 'heldDown', 'heldRight'), tilt: keyOf('heldTiltLeft', 'heldTiltRight') }));
    }
  });
  const joystick = joystickElements.base
    ? createJoystick(joystickElements.base, joystickElements.knob, {
        blocked: () => isBlocked() || app.menu.state.open || app.isPreparing()
      })
    : null;

  // ---- 視点 ----
  const ceilingAt = (pos) => {
    const roomCeiling = rooms.current()?.ceilingAt?.(pos);
    if (roomCeiling !== undefined) return roomCeiling;
    return typeof world?.ceiling === 'function' ? world.ceiling(pos) : (world?.ceiling ?? ceiling);
  };
  const view = createViewCamera({ camera, actor: group, ceiling: ceilingAt, firstPersonFovKey: pref('first-person-fov') });
  const firstPerson = () => view.state.mode === VIEW.FIRST;
  listen(globalThis, 'resize', () => view.updateFov());
  // dx は右、dy は下へ向ける量（ラジアン）
  function rotateView(dx, dy) {
    view.setYaw(view.state.yaw - dx);
    view.setPitch(view.state.pitch + dy);
  }
  const look = createLookInput({
    canvas: renderer.domElement,
    rotate: rotateView,
    isPinching: () => playerInput?.isPinching() ?? false,
    // クリックすると腕を振る。フック player:swing（判定）で止められる
    onClick: (event) => {
      if (!isBlocked() && !movement.isProne() && hooks.check('player:swing')) {
        startSwing();
        hooks.emit('player:swing-click', event);
      }
    },
    // Alt を押しながらのクリックは、フック input:alt-click（書き換え）で扱う。扱ったプラグインは true を返す
    onAltClick: (e) => hooks.applyFilters('input:alt-click', false, e),
    onPrimaryStart: (e) => hooks.applyFilters('input:primary-start', false, e),
    onPrimaryEnd: () => hooks.emit('input:primary-end'),
    ...lookOptions,
    sensitivity: lookSensitivity ?? lookOptions.sensitivity,
    // フック look:enabled（判定）で、視点を回さない間を決められる（モニターや選択画面を開いている間など）
    blocked: () => isBlocked() || app.menu.state.open || lookOptions.blocked?.() || !hooks.check('look:enabled'),
    onLockChange(locked) {
      if (locked) document.body.classList.remove('top-bar-visible');
      if (crosshair) crosshair.style.display = locked && firstPerson() ? 'block' : 'none';
      lookOptions.onLockChange?.(locked);
    }
  });
  // 1人称でポインターロックしている間に出す照準
  const crosshair =
    inputOptions !== false && inputOptions.crosshair !== false
      ? document.body.appendChild(Object.assign(document.createElement('div'), { className: 'crosshair' }))
      : null;
  const touchUi = createTouchUi();
  listen(renderer.domElement, 'wheel', (e) => view.zoom(Math.exp(e.deltaY * 0.0012)), { passive: true });
  hookDisposers.push(hooks.on('look:rotate', ({ dx, dy }) => rotateView(dx, dy)));
  // 透け眉（前髪越しに眉毛を見せる）と、1人称の腕の表示
  const display = {
    brow: loadPref(pref('brow-overlay'), false, undefined, { share: 'brow-overlay' }),
    arms: loadPref(pref('first-person-hands'), showArms, undefined, { share: 'first-person-hands' }),
    // 2人称・3人称で、顔をカメラの方へ向ける
    headLook: loadPref(pref('head-look'), true, undefined, { share: 'head-look' })
  };
  function toggleBrowOverlay() {
    savePref(pref('brow-overlay'), (display.brow = !display.brow));
    showToast(t(display.brow ? 'metaroom.player.brow.on' : 'metaroom.player.brow.off'));
  }
  function toggleHeadLook() {
    savePref(pref('head-look'), (display.headLook = !display.headLook));
    showToast(t(display.headLook ? 'metaroom.player.headLook.on' : 'metaroom.player.headLook.off'));
  }
  function setArms(on) {
    savePref(pref('first-person-hands'), (display.arms = on));
  }
  const renderArms = createFirstPersonArms(avatar);

  // ---- アバターの動き（歩行・エモート・動作・首の向き・手の追跡） ----
  const headLook = { yaw: 0, pitch: 0 };
  const trackedHands = createTrackedHands();
  const tracked = { head: null };
  const shownHands = [];
  const rig = () => avatar.bones || (avatar.vrm ? null : avatar.defaultParts);
  const actions = createAvatarActions({
    camera,
    actor: group,
    rig,
    height: () => avatar.height,
    firstPerson,
    prone: () => movement.state.proneBlend
  });
  const emotes = () => (host.registries.has('emote') ? host.registries.of('emote') : null);
  // プラグインが登録した動作（エモートの一覧には出さず、マルチプレイで共有する）。値は (params) => 定義
  const avatarActions = () => (host.registries.has('avatar-action') ? host.registries.of('avatar-action') : null);
  // エモート・動作の定義（相手のアバターにも使う）
  function resolveEmote(id, params) {
    if (typeof id !== 'string') return null;
    return actions.resolve(id, params) ?? avatarActions()?.get(id)?.(params || {}) ?? emotes()?.get(id) ?? null;
  }
  const isSharedEmote = (id) =>
    AVATAR_ACTION_IDS.includes(id) || Boolean(avatarActions()?.has(id)) || Boolean(emotes()?.has(id));
  function playEmote(id, def = resolveEmote(id), params = null) {
    if (id) heldAim.setManual(false);
    character.playEmote(id, def, params);
  }
  // 腕を振る。2人称・3人称では顔の向いている方へ振る
  function startSwing() {
    if (emote.id === 'pickup' || emote.id === 'swing') return;
    const face = !firstPerson() && avatar.bones?.head ? headLook : null;
    actions.swingFacing.yaw = face?.yaw ?? 0;
    actions.swingFacing.pitch = face?.pitch ?? 0;
    playEmote('swing', actions.swing, { facing: [actions.swingFacing.yaw, actions.swingFacing.pitch] });
  }
  const isFirstPersonSwing = () => firstPerson() && emote.id === 'swing';
  // 姿勢の計算に渡す状態。pose.context() の値を加える（家具を持つ姿勢など）
  function poseContext() {
    const context = hooks.applyFilters('player:pose-context', {
      root: avatar.root,
      actor: group,
      rig: rig(),
      emote,
      crouch: movement.state.crouchBlend,
      deep: movement.state.deepCrouchBlend,
      prone: movement.state.proneBlend,
      tuck: movement.jumpTuck(),
      slope: gait.state.slope,
      floor: !!sitState.seat?.floor,
      hipY: hipY(),
      height: avatar.height,
      hands: trackedHands,
      local: true,
      firstPersonSwing: isFirstPersonSwing(),
      heldAim: heldAim.value(),
      ...poseOptions.context?.()
    });
    return heldAim.manualActive() && !emote.id && !(context.heldRight > 0) && !context.carryPose
      ? { ...context, heldRight: 1, manualArm: true }
      : context;
  }
  // 参加者のアバターの姿勢に渡す状態。player:remote-pose-context で、受け取った動作（action）から項目を加える
  const remotePoseContext = (context, action) => hooks.applyFilters('player:remote-pose-context', context, action);
  // 姿勢を当てる。pose.apply で置き換えられる（相手のアバターにも使う）
  function applyPose(phase, walk, run, sprint, sit, dt, context = poseContext()) {
    if (context.local) shownHands.length = 0;
    const apply = poseOptions.apply ?? applyBodyPose;
    apply(phase, walk, run, sprint, sit, dt, { ...context, shownHands: context.local ? shownHands : null });
  }
  // 首の向き。1人称では共有する視線角度をそのまま自分の頭にも反映する。
  // これで右上のFace Mirrorと、ほかの参加者から見える頭の向きを一致させる。
  function lookTarget() {
    const bones = avatar.bones;
    if (!bones?.head) return { yaw: 0, pitch: 0 };
    // フック player:head-look（判定）で、カメラへの頭の追従を止められる（ペイント中など）
    if (!hooks.check('player:head-look')) return { yaw: 0, pitch: 0 };
    if (firstPerson()) return sharedLook();
    if (movement.state.proneBlend > 0) return { yaw: 0, pitch: 0 };
    const point = poseOptions.lookAt?.() ?? null;
    const target = point || (display.headLook && !emote.id ? camera.position : null);
    let look = { yaw: 0, pitch: 0 };
    if (tracked.head && !point && !emote.id)
      look = clampHeadLook(tracked.head.yaw, tracked.head.pitch);
    else if (emote.id === 'swing') look = { ...actions.swingFacing };
    else if (target) look = headLookToward(bones, group, target);
    const focus = emote.id === 'swing' ? 1 : 1 - gait.state.sprint * gait.state.walk;
    return { yaw: look.yaw * focus, pitch: look.pitch * focus };
  }
  // マルチプレイで送る顔の向き。1人称では自分の頭を動かさないため、視線（カメラの向き）から求める
  function sharedLook() {
    if (!firstPerson()) return { yaw: headLook.yaw, pitch: headLook.pitch };
    if (!avatar.bones?.head || movement.state.proneBlend > 0) return { yaw: 0, pitch: 0 };
    const wrap = (a) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
    const yaw = tracked.head ? tracked.head.yaw : display.headLook && hooks.check('player:head-look') ? wrap(view.state.yaw - group.rotation.y) : 0;
    const pitch = tracked.head ? tracked.head.pitch : display.headLook && hooks.check('player:head-look') ? view.state.pitch : 0;
    return clampHeadLook(yaw, pitch);
  }
  // しゃがみ・走りのキーを、押している間だけ有効にするか（hold）、押すたびに切り替えるか（toggle）
  const inputModes = createInputModes();
  // 自分のアバターの毎フレームの更新（姿勢・首の向き・表情）は AvatarController が行う
  const controller = new AvatarController({
    resolveEmote,
    applyPose,
    local: { context: poseContext, lookTarget, look: headLook, vrm: () => avatar.vrm }
  });
  let releasePresentationRendering = null;
  let releaseMovementRendering = null;
  let cancelBlinkWakeup = null;
  let blinkWakeupAt = null;
  function updateBlinkActivity() {
    const delay = controller.nextAutoBlinkIn();
    const deadline = delay === null ? null : performance.now() + delay;
    if (deadline === null) {
      cancelBlinkWakeup?.();
      cancelBlinkWakeup = null;
      blinkWakeupAt = null;
    } else if (!cancelBlinkWakeup || Math.abs(deadline - blinkWakeupAt) > 24) {
      cancelBlinkWakeup?.();
      cancelBlinkWakeup = app.scheduleAt?.(deadline, 'local-auto-blink') ?? null;
      blinkWakeupAt = deadline;
    }
  }
  function stopPresentationActivity() {
    cancelBlinkWakeup?.();
    cancelBlinkWakeup = null;
    blinkWakeupAt = null;
    releasePresentationRendering?.();
    releasePresentationRendering = null;
    releaseMovementRendering?.();
    releaseMovementRendering = null;
  }
  // 伏せたときに体が床に埋まらないよう持ち上げた量（m）
  let floorLift = 0;

  // ---- 移動・座る ----
  // 移動・姿勢・着席・歩行・エモートは、ほかの参加者やAIと共通の createCharacter が扱い、ここでは入力と条件を渡す
  const { input: movementInput = {}, ...movementRest } = movementOptions;
  // 当たり判定と乗れる箱は、フック player:colliders・player:supports（書き換え）で加えられる
  // 床の種類（足音を変える）は、フック floor:surface（書き換え）で部屋が答える
  const emitFootstep = (run, side) =>
    hooks.emit('player:footstep', run, side, hooks.applyFilters('floor:surface', null, group.position));
  // topY を持つコライダーは、そのまま乗れる面でもある。player:colliders に
  // 足すだけで台座などに乗れるよう、supports 側にも自動で含める
  // （同じ箱が両方に登録されていても重複させない）
  const collidersForRoom = (room, resolvePush) =>
    hooks.applyFilters('player:colliders', [...(world?.colliders?.() ?? []), ...rooms.colliders()],
      { room, resolveAvatarPush: resolvePush });
  const colliders = () => {
    const room = rooms.currentId();
    const resolvePush = (entity, dx, dz, collider) => resolveAvatarPush(entity, dx, dz, {
      collider,
      colliders: () => collidersForRoom(room),
      clampToRoom: (position, bodyRadius) => {
        if (typeof world?.clampToRoom === 'function') return world.clampToRoom(position, bodyRadius);
        rooms.clamp(position, bodyRadius);
        return true;
      }
    });
    return collidersForRoom(room, resolvePush);
  };
  const supports = () => hooks.applyFilters('player:supports',
    withColliderSupports([...(world?.supports?.() ?? []), ...rooms.supports()], colliders()));
  const spatial = createSpatialQuery({ actor: group, supports });
  const characterMovement = {
    radius,
    spatial,
    world: {
      ceiling: ceilingAt,
      clampToRoom: (pos, r) => (rooms.clamp(pos, r), true),
      ...world,
      ceiling: ceilingAt,
      colliders,
      supports
    },
    avatarHeight: () => avatar.height,
    view: { firstPerson, secondPerson: () => view.state.mode === VIEW.SECOND, yaw: () => view.state.yaw },
    input: {
      // フック input:sprint（書き換え）で、ゲームコントローラーなどからも走れる
      sprintHeld: () =>
        keyboard.state.sprintHeld ||
        inputModes.read('sprint', keyboard.bindingHeld('sprint')) ||
        (!isBlocked() && !app.isPreparing() && Boolean(joystick?.sprint)) ||
        hooks.applyFilters('input:sprint', false),
      setSprintHeld: (on) => (keyboard.state.sprintHeld = on),
      // 座っている間は、キーで立ち上がるだけにし、しゃがみの切り替えを残さない
      sneakHeld: () =>
        !movesCamera() && (sitState.active ? inputModes.reset('sneak', keyboard.bindingHeld('sneak')) : inputModes.read('sneak', keyboard.bindingHeld('sneak'))),
      showCrouch: showCrouchButton,
      showProne: (active) => showProneButton(active, t),
      ...movementInput
    },
    playFootstep: emitFootstep,
    showToast,
    t,
    hooks,
    controllers: host.registries.of('movement'),
    ...movementRest,
    // 姿勢を変えられるか・うつ伏せになれるか・うつ伏せから起きられるかは、フック（判定）でも止められる
    canChangePosture: () =>
      !isBlocked() && (movementRest.canChangePosture?.() ?? true) && hooks.check('player:posture'),
    canLieDown: () => (movementRest.canLieDown?.() ?? true) && hooks.check('player:lie-down'),
    canStandFromProne: () => (movementRest.canStandFromProne?.() ?? true) && hooks.check('player:stand-from-prone')
  };
  // 座れる場所。seats に渡した物・登録先 seat に登録した物（room を指定した物はその部屋にいる間）・createObjects で置いた物
  const currentSeats = () => {
    const room = rooms.currentId() ?? null;
    const registered = host.registries.of('seat').values().map((entry) => entry.seat ?? entry)
      .filter((seat) => seat.room === undefined || seat.room === room);
    return hooks.applyFilters('player:seats', [...new Set([...seats(), ...registered])], { room });
  };
  const hipY = () => rigHipY(avatar.bones || avatar.defaultParts, avatar.height);
  const characterSitting = {
    seats: currentSeats,
    spatial,
    showToast,
    t,
    ...sittingOptions,
    onSeated: (seat) => hooks.emit('player:seated', seat, group.position.clone()),
    onStood: (seat) => hooks.emit('player:stood', seat, group.position.clone()),
    // 座れるか（椅子なら player:sit、床なら seat が null）・立てるかはフック（判定）、
    // ほかの参加者が座っている椅子かはフック player:seat-occupied（書き換え）でも決められる
    canSit: (seat) => (sittingOptions.canSit?.(seat) ?? true) && hooks.check('player:sit', seat),
    canStand: () => (sittingOptions.canStand?.() ?? true) && hooks.check('player:stand'),
    isSeatOccupied: (seat) =>
      hooks.applyFilters('player:seat-occupied', sittingOptions.isSeatOccupied?.(seat) ?? false, seat)
  };
  const character = createCharacter({
    actor: group,
    hipY,
    resolveEmote,
    // 片足が着くたびに pose.footstep(run, side) を呼び、フック player:footstep で知らせる（足音）
    onStep(run, side) {
      poseOptions.footstep?.(run, side);
      emitFootstep(run, side);
    },
    movement: characterMovement,
    sitting: characterSitting
  });
  const { movement, sitting, sitState, gait, emote } = character;
  // 身体は AvatarEntity（WorldObject > EntityObject > AvatarEntity）。
  // プレイヤーは「参加者が操作する AvatarEntity」で、視点・入力・操作UIは
  // player-control 側の責務として、この実体に付ける。context.player は同じ実体。
  const entity = new AvatarEntity({
    name: 'player', character, position: group.position.toArray(), yaw: group.rotation.y
  })._markAdded();

  // ---- 写真モード ----
  const photo = createPhotoMode({
    t,
    showToast,
    canvas: renderer.domElement,
    // 撮影の描画は、フック photo:render（書き換え）で包める（画面のテクスチャを差し替えて撮るなど）
    render: () => hooks.applyFilters('photo:render', () => render(camera))(),
    actor: group,
    yaw: () => view.state.yaw,
    mirrored: () => view.state.mode === VIEW.SECOND,
    bounds,
    ...photoOptions,
    // 始められるかはフック photo:start（判定）、開始・終了はフック photo:change（通知）でも扱える
    canStart: () => (photoOptions.canStart?.() ?? true) && hooks.check('photo:start'),
    onChange: (state) => {
      photoOptions.onChange?.(state);
      hooks.emit('photo:change', state);
    }
  });

  // ---- Webカメラの顔・手の追跡 ----
  const faceTracking = createFaceTracking({
    ...faceTrackingOptions,
    t: faceTrackingOptions.t ?? t,
    showToast: faceTrackingOptions.showToast ?? showToast,
    onExpressions: (weights) => {
      (faceTrackingOptions.onExpressions ?? setFaceTrackingWeights)(weights);
      app.invalidate();
    },
    onHeadPose: (pose) => {
      (faceTrackingOptions.onHeadPose ?? ((value) => { tracked.head = value; }))(pose);
      app.invalidate();
    },
    onHands: (hands) => {
      (faceTrackingOptions.onHands ?? ((value) => setTrackedHands(trackedHands, value)))(hands);
      app.invalidate();
    },
    mirrored: faceTrackingOptions.mirrored ?? (() => view.state.mode === VIEW.THIRD)
  });

  // 写真モードで、移動・上下のキーがカメラを動かすか（キー photoAvatar を押している間は本人を動かす）
  const movesCamera = () => photo.state.active && !photo.state.movesAvatar && !keyboard.bindingHeld('photoAvatar');
  hookDisposers.push(hooks.filter('input:command', (ok, id) => ok && !(id === 'jump' && movesCamera())));

  // ---- 操作（command） ----
  const COMMANDS = {
    jump: () => movement.startJump(),
    sit: () => sitting.toggle(),
    prone: () => movement.toggleProne(),
    cycleView: () => view.cycle(),
    firstView: () => view.setMode(VIEW.FIRST),
    secondView: () => view.setMode(VIEW.SECOND),
    thirdView: () => view.setMode(VIEW.THIRD),
    photo: () => photo.toggle(),
    brow: toggleBrowOverlay,
    crouch: () => movement.toggleDeepCrouch(),
    fullscreen: () => toggleFullscreen()
  };
  // commands にオブジェクトを渡すと、同じ ID の操作を差し替える（null で登録しない）
  if (commands) {
    const overrides = typeof commands === 'object' ? commands : {};
    for (const [id, run] of Object.entries({ ...COMMANDS, ...overrides })) {
      if (run && !host.registries.of('command').has(id)) registrationDisposers.push(host.registries.register('command', id, run));
    }
  }

  // ---- キー・Esc・右クリック・タッチのボタン ----
  // 全画面にして、Ctrl+W などのキーも部屋の操作に使えるようキーボードを確保する
  const keyboardLock = createKeyboardLock();
  async function toggleFullscreen() {
    const codes = Object.keys(keyboard.arrowKeys).flatMap(keyboard.movementKeys);
    const modifiers = ['Control', 'Shift', 'Alt'];
    const result = await keyboardLock.toggle(['KeyW', ...codes.filter((code) => !modifiers.includes(code))]);
    if (['locked', 'unsupported', 'failed'].includes(result)) showToast(t(`metaroom.player.fullscreen.${result}`));
  }
  const playerInput =
    inputOptions === false
      ? null
      : bindPlayerInput({ app, renderer, keyboard, look, view, photo, sitting, movement }, inputOptions);

  // ---- 近くの操作（調べる・座るなど） ----
  const interaction =
    interactionOptions === false
      ? null
      : createPlayerInteraction(
          {
            host, hooks, t, bindings, group, sitState, sitting, seats: currentSeats, spatial, isBlocked, camera, view, firstPerson,
            addButton: app.frame?.addButton,
            secondPerson: () => view.state.mode === VIEW.SECOND,
            colliders: () => characterMovement.world.colliders(),
            radius,
            reachHeight: () => avatar.height * (movement.isProne() ? 0.15 : 0.65 - 0.25 * movement.state.crouchBlend)
          },
          interactionOptions
        );

  // ---- アクションメニュー ----
  // メニューを閉じたら視点のポインターロックを戻し、移動のキーはメニューの数字キーの処理から除く
  hookDisposers.push(hooks.on('menu:relock', () => void look.requestLock()));
  hookDisposers.push(hooks.filter('menu:movement-key', (moving, code) => moving || keyboard.isMovementKey(code)));
  const facePreview = createFacePreview({
    renderer,
    scene,
    actor: group,
    avatar,
    rig,
    height: () => avatar.height,
    render,
    prefKey: pref('face-preview')
  });

  if (menu)
    disposePlayerMenu = registerPlayerMenu({
      host,
      t,
      avatar,
      movement,
      view,
      photo,
      facePreview,
      emote,
      emotes,
      playEmote,
      armControl: {
        active: heldAim.manualActive,
        available: heldAim.manualAvailable,
        toggle() {
          if (heldAim.manualActive()) heldAim.setManual(false);
          else if (heldAim.setManual(true)) stopEmote(emote);
        }
      },
      sitState,
      sitting,
      keyboardLock,
      toggleFullscreen
    });

  // ---- 設定画面 ----
  if (settings)
    disposePlayerSettings = registerPlayerSettings({
      host,
      t,
      order: settingsOrder,
      view,
      look,
      touchUi,
      frame: app.frame,
      display,
      setArms,
      toggleHeadLook,
      toggleBrowOverlay,
      faceTracking,
      inputModes
    });

  // ---- 毎フレーム ----
  // 移動の入力（キー・バーチャルスティック。input:move フックでゲームコントローラーなども加わる）
  function readMove() {
    // UIや準備状態によって入力が無効になったら、前のタッチを復元しない。
    joystick?.sync();
    let forward = 0;
    let right = 0;
    // 画面の準備を待つ間は、見えないまま歩かせない
    if (!isBlocked() && !app.isPreparing()) {
      forward = Number(keyboard.movementKeyHeld('forward')) - Number(keyboard.movementKeyHeld('backward'));
      right = Number(keyboard.movementKeyHeld('right')) - Number(keyboard.movementKeyHeld('left'));
      if (joystick) {
        forward -= joystick.vector.y;
        right += joystick.vector.x;
      }
    }
    return hooks.applyFilters('input:move', { forward, right });
  }

  // アバターの姿勢を更新する。moving は歩いているかどうか
  let poseError = null;
  function updatePose(dt, moving) {
    interaction?.update(dt);
    character.animate(dt, moving);
    try {
      const active = character.render({ controller }, dt);
      if (active && !releasePresentationRendering)
        releasePresentationRendering = app.keepRendering?.('local-presentation') ?? null;
      else if (!active && releasePresentationRendering) {
        releasePresentationRendering();
        releasePresentationRendering = null;
      }
      floorLift = controller.floorLift;
      poseError = null;
    } catch (error) {
      releasePresentationRendering?.();
      releasePresentationRendering = null;
      const message = String(error?.message || error);
      if (poseError !== message) console.error('Local avatar update failed', error);
      poseError = message;
    }
  }
  // 1人称で腕を振るときは、カメラを置いた後に腕の向きを決める
  function updateFirstPersonPose(dt) {
    if (!isFirstPersonSwing() || poseError) return;
    try {
      const bones = rig();
      if (bones) applyEmoteAim(bones, emote, group, false, shownHands);
      controller.updateNativeVrm(dt, group, avatar.vrm);
    } catch (error) {
      console.error('First person avatar update failed', error);
    }
  }

  // カメラは、今いる部屋の範囲（camera.margin だけ外まで）に収める。部屋がなければ bounds の少し内側
  let cameraDt = 0;
  const defaultClamp = (pos) => {
    if (rooms.current()) {
      const b = rooms.cameraBounds(cameraDt);
      pos.x = THREE.MathUtils.clamp(pos.x, b.minX, b.maxX);
      pos.z = THREE.MathUtils.clamp(pos.z, b.minZ, b.maxZ);
      pos.y = THREE.MathUtils.clamp(pos.y, 0.1, ceilingAt(group.position) - 0.1);
      return;
    }
    const b = bounds();
    pos.x = THREE.MathUtils.clamp(pos.x, b.minX + 0.1, b.maxX - 0.1);
    pos.z = THREE.MathUtils.clamp(pos.z, b.minZ + 0.1, b.maxZ - 0.1);
    pos.y = THREE.MathUtils.clamp(pos.y, 0.1, ceiling - 0.1);
  };
  const eye = new THREE.Vector3();
  // 体の部分の位置。顔（目の高さ）は、頭のボーン（首の付け根の近く）より少し上とする
  const partPosition = (part) => avatarPartPosition(rig(), avatar.height, part);
  // 目の高さ（しゃがむ・伏せると下がる）から、視点ごとにカメラを置く。
  // 写真モードでは、ジャンプ・スニークのキーでカメラを上下に動かす（床から天井の手前まで）。
  // view.hideAvatar() が true の間はアバターを隠し、view.override(dt) が true を返せばカメラを置かない
  function updateCamera(dt) {
    cameraDt = dt;
    playerInput?.updateViewButton();
    playerInput?.updateTouchButtons();
    if (avatar.root) avatar.root.visible = !firstPerson() && !viewOptions.hideAvatar?.() && hooks.check('view:avatar');
    // 視点の高さは固定の「身長×0.9」ではなく、実際の頭ボーンから求める。
    // しゃがみ・ジャンプ・着席・うつ伏せ・身長変更・アバター固有の頭の位置に追従する。
    const face = partPosition('face');
    let eyeY;
    if (face) {
      eye.copy(face);
      eyeY = eye.y - group.position.y;
    } else {
      const crouchDrop = avatar.root ? Math.min(0, avatar.root.position.y - floorLift) : 0;
      const prone = THREE.MathUtils.smoothstep(movement.state.proneBlend, 0, 1);
      eyeY = THREE.MathUtils.lerp(avatar.height * 0.9 + crouchDrop, 0.26, prone) + floorLift;
      const headForward = firstPerson() ? (avatar.height * 0.9 - hipY()) * prone : 0;
      eye.set(
        group.position.x + Math.sin(group.rotation.y) * headForward,
        group.position.y + eyeY,
        group.position.z + Math.cos(group.rotation.y) * headForward
      );
    }
    if (photo.state.active) {
      const base = group.position.y + eyeY;
      // photo.maxHeight: カメラを上げられる高さ（m）。省略すると天井の 0.2 m 下
      const top = photoOptions.maxHeight ?? (Number.isFinite(ceiling) ? ceiling - 0.2 : base + 2);
      photo.lift(
        movesCamera() ? Number(keyboard.bindingHeld('jump')) - Number(keyboard.bindingHeld('sneak')) : 0,
        dt,
        0.15 - base,
        top - base
      );
    }
    eye.x += photo.state.shift.x;
    eye.y += photo.state.lift;
    eye.z += photo.state.shift.z;
    // フック view:override（書き換え）: プラグインがカメラを置いたときは true を返す（モニターの前へ寄せるなど）
    if (viewOptions.override?.(dt) || hooks.applyFilters('view:override', false, dt)) return;
    // 1人称で拾う物などを見る動作の間は、視線をそちらへ寄せる
    const target = firstPerson() && !photo.state.active && emote.def?.viewTarget?.();
    view.update({
      head: eye,
      baseY: group.position.y + photo.state.lift,
      height: avatar.height,
      partPosition,
      focus: target ? { target, weight: emote.blend * (emote.def.viewWeight?.(emote.t) ?? 1) } : null,
      clamp: clampCamera ?? defaultClamp
    });
  }
  function updateBrows() {
    updateBrowOverlays(avatar.browOverlays, {
      camera,
      actor: group,
      enabled: display.brow,
      firstPerson: firstPerson()
    });
  }

  // 1人称で腕を表示するときは、腕だけを重ねて描画する（view.showArms() が false の間は重ねない）
  // フック render:frame（書き換え）で、腕も含めた描画をする関数を包める（画面全体の効果など）
  function render(renderCamera = camera) {
    return hooks.applyFilters('render:frame', () => drawScene(renderCamera), renderCamera)();
  }
  function drawScene(renderCamera) {
    const draw = () => renderer.render(scene, renderCamera);
    const arms =
      firstPerson() &&
      display.arms &&
      renderCamera === camera &&
      viewOptions.showArms?.() !== false &&
      hooks.check('view:arms');
    if (arms) return renderArms(draw, shownHands);
    return draw();
  }

  // 1フレーム分を進める。戻り値は歩いているかどうか（歩行のポーズに使う）
  function step(dt, move = readMove()) {
    // フック player:height（判定）が false の間は、しゃがみ・ジャンプで高さを変えない（ドアをくぐる間など）
    const busy = !hooks.check('player:height');
    const aside = movesCamera();
    if (aside) photo.move(move.forward, move.right, dt);
    return character.step(dt, aside ? null : move, busy);
  }

  // 移動・ポーズ・カメラ・描画をまとめて行う。app.start((dt) => player.update(dt)) で使う
  // フック player:before-update（通知）は移動の前、player:walking（書き換え）で歩行のポーズにするかを変え、
  // player:update（通知）は移動の後に呼ぶ。camera:update（判定）が false の間はカメラを置かない（VR など）。
  // render:camera（書き換え）で描画に使うカメラを変え、player:render（通知）は描画の直前に呼ぶ
  function update(dt) {
    if (disposed) return;
    hooks.emit('player:before-update', dt);
    heldAim.update(dt);
    const move = readMove();
    const blendBefore = [
      movement.state.crouchBlend,
      movement.state.deepCrouchBlend,
      movement.state.proneBlend,
      sitState.blend
    ];
    const moving = hooks.applyFilters('player:walking', step(dt, move), dt);
    const blendTransition = blendBefore.some((value, index) =>
      Math.abs(value - [
        movement.state.crouchBlend,
        movement.state.deepCrouchBlend,
        movement.state.proneBlend,
        sitState.blend
      ][index]) > 1e-4
    );
    const photoCameraMoving = photo.state.active && !photo.state.movesAvatar &&
      (keyboard.bindingHeld('jump') || keyboard.bindingHeld('sneak'));
    const heldAimMoving = ['heldUp', 'heldDown', 'heldLeft', 'heldRight', 'heldTiltLeft', 'heldTiltRight']
      .some((id) => keyboard.bindingHeld(id));
    const movementActive = Boolean(
      moving ||
      movement.jump.active ||
      sitState.active && sitState.phase !== 'seated' ||
      blendTransition ||
      portal()?.current() ||
      photoCameraMoving ||
      heldAimMoving ||
      (movesCamera() && (Math.abs(move.forward) > 0.01 || Math.abs(move.right) > 0.01))
    );
    if (movementActive && !releaseMovementRendering)
      releaseMovementRendering = app.keepRendering?.('local-player-movement') ?? null;
    else if (!movementActive && releaseMovementRendering) {
      releaseMovementRendering();
      releaseMovementRendering = null;
    }
    hooks.emit('player:update', dt, moving);
    updatePose(dt, moving);
    updateBlinkActivity();
    if (hooks.check('camera:update')) updateCamera(dt);
    updateFirstPersonPose(dt);
    const renderCamera = hooks.applyFilters('render:camera', camera);
    rooms.updateVisibility();
    const currentRoom = rooms.current();
    roomCameraCutaway.update(
      currentRoom,
      renderCamera,
      group.position,
      avatar.height,
      view.state.mode === VIEW.THIRD && !photo.state.active && !renderer.xr?.isPresenting
    );
    app.renderDistance?.useRoom(currentRoom);
    hooks.emit('player:render', renderCamera);
    updateBrows();
    roomWarmup.update(dt);
    render(renderCamera);
    facePreview.render();
    return { camera: renderCamera, rendered: true };
  }

  const api = Object.assign(entity, {
    group,
    character,
    entity,
    avatarEntity: entity,
    rooms,
    avatar,
    keyboard,
    joystick,
    bindings,
    view,
    look,
    touchUi,
    movement,
    sitState,
    sitting,
    photo,
    facePreview,
    faceTracking,
    emote,
    gait,
    headLook,
    trackedHands,
    shownHands,
    display,
    actions,
    controller,
    firstPerson,
    hipY,
    floorLift: () => floorLift,
    handItems,
    poseContext,
    remotePoseContext,
    applyPose,
    resolveEmote,
    isSharedEmote,
    playEmote,
    startSwing,
    isFirstPersonSwing,
    inputModes,
    lookTarget,
    sharedLook,
    trackedHead: () => tracked.head,
    toggleBrowOverlay,
    toggleHeadLook,
    setArms,
    readMove,
    step,
    updatePose,
    interaction,
    updateFirstPersonPose,
    updateCamera,
    updateBrows,
    render,
    update,
    stopPresentationActivity,
    stopRoomWarmup: () => roomWarmup.dispose(),
    dispose() {
      if (disposed) return false;
      disposed = true;
      const failures = [];
      const attempt = (fn) => {
        try { fn(); } catch (error) { failures.push(error); }
      };
      attempt(stopPresentationActivity);
      attempt(() => roomCameraCutaway.reset());
      attempt(() => photo.dispose?.());
      attempt(() => faceTracking.dispose?.());
      attempt(() => disposePlayerMenu?.());
      attempt(() => disposePlayerSettings?.());
      for (const off of hookDisposers.splice(0).reverse()) attempt(off);
      for (const off of registrationDisposers.splice(0).reverse()) attempt(off);
      attempt(() => roomWarmup.dispose?.());
      attempt(() => playerInput?.dispose?.());
      attempt(() => joystick?.dispose?.());
      attempt(() => keyboard.dispose?.());
      attempt(() => look.dispose?.());
      attempt(() => touchUi.dispose?.());
      attempt(() => touchControlElements?.dispose?.());
      attempt(() => keyboardLock.dispose?.());
      attempt(() => interaction?.dispose?.());
      attempt(() => facePreview.dispose?.());
      attempt(() => avatar.dispose?.());
      for (const remove of lifecycleListeners.splice(0).reverse()) attempt(remove);
      attempt(() => crosshair?.remove());
      attempt(() => group.removeFromParent());
      attempt(() => app.provide?.('player', null));
      if (failures.length) throw new AggregateError(failures, 'Player disposal was incomplete');
      return true;
    }
  });
  if (autoUpdate) {
    if (typeof app.onUpdate !== 'function')
      throw new Error('createPlayer: autoUpdate needs app.onUpdate (use createMetaroom app)');
    hookDisposers.push(app.onUpdate((dt) => update(dt)));
    // 更新だけでなく描画も始める。app.start() の前に例外が出るHTMLでも
    // UIだけ出て真っ暗、にならない。start は冪等で、後から
    // app.start(update) と呼べば update の差し替えになる
    app.start?.();
  }
  // プラグインの context から context.player で使えるようにする
  app.provide?.('player', api);
  return api;
}
