// プレイヤー（自分のアバターと、移動・座る・視点・写真・入力）をまとめて作る。
// createMetaroom の戻り値 app を受け取り、各部品（createAvatarLoader・createMovement・createSitting・
// createViewCamera・createLookInput・createTouchUi・createKeyboardInput・createJoystick・createPhotoMode・
// createFaceTracking）を組み合わせる。部品ごとのオプションは、同じ名前のオプションで上書きできる。
//
//   const player = createPlayer(app, { world, seats, bounds, ceiling });
//   app.start((dt) => player.update(dt));
//
// 操作は command・keybind のレジストリに登録する（commands: false で登録しない）。
// 設定画面には「表示」「アバター」の項目を加える（settings: false で加えない）。
import * as THREE from 'three';
import {
  availableExpressions,
  getActiveExpression,
  setExpression,
  setFaceTrackingWeights,
  getAutoBlinkEnabled,
  toggleAutoBlink
} from '@metaroom/avatar/avatar-expression-state.js';
import { createAvatarLoader } from '../avatar/avatar-loader.js';
import { updateBrowOverlays } from '../avatar/brow-overlay.js';
import { createFaceTracking } from '../avatar/face-tracking.js';
import { createFirstPersonArms } from '../avatar/first-person.js';
import { AVATAR_ACTION_IDS, createAvatarActions } from '../avatar/actions.js';
import { AvatarController } from '../avatar/avatar-controller.js';
import {
  advanceEmote,
  applyBodyPose,
  applyEmoteAim,
  clampHeadLook,
  createEmoteState,
  createGait,
  createTrackedHands,
  headLookToward,
  keepAboveFloor,
  setTrackedHands,
  startEmote
} from '../avatar/pose.js';
import { createKeyboardInput } from '../input/keyboard.js';
import { keyLabel, matchesBinding } from '../input/key-bindings.js';
import { createActions } from '../interaction/actions.js';
import { keyCapIcon, mouseRightIcon, renderActionPrompt } from '../ui/action-prompt.js';
import { createKeyboardLock, createLookInput, createTouchUi } from '../input/look.js';
import { createJoystick, createPinchZoom } from '../input/touch.js';
import { loadPref, savePref } from '../prefs.js';
import { createMovement } from './movement.js';
import { createPhotoMode } from './photo.js';
import { createAreas } from '../world/areas.js';
import { createSitState, createSitting } from './sitting.js';
import { VIEW, createViewCamera } from './view-camera.js';

// 既定のキー割り当て。[キー, 言語のキー, グループ]
const KEYBINDS = {
  forward: ['KeyW', 'forward', 'move'],
  backward: ['KeyS', 'backward', 'move'],
  left: ['KeyA', 'left', 'move'],
  right: ['KeyD', 'right', 'move'],
  sprint: ['Shift', 'sprint', 'move'],
  sneak: ['KeyC', 'sneak', 'move'],
  jump: ['Space', 'jump', 'move'],
  sit: ['KeyX', 'sit', 'posture'],
  prone: ['KeyZ', 'prone', 'posture'],
  cycleView: ['KeyV', 'cycleView', 'view'],
  firstView: ['Digit1', 'firstView', 'view'],
  secondView: ['Digit2', 'secondView', 'view'],
  thirdView: ['Digit3', 'thirdView', 'view'],
  photo: ['KeyP', 'photo', 'view'],
  photoAvatar: ['Alt', 'photoAvatar', 'view'],
  brow: ['KeyB', 'brow', 'view']
};

// アクションメニューのアイコン（Font Awesome の名前から fa- を除いたもの）
const EXPRESSION_ICONS = {
  joy: 'face-laugh-beam',
  angry: 'face-angry',
  sad: 'face-sad-tear',
  surprised: 'face-surprise',
  wink: 'face-grin-wink',
  blink: 'face-tired',
  jito: 'face-rolling-eyes'
};
const SPEED_ICONS = [
  'person-walking',
  'person-walking',
  'person-walking-arrow-right',
  'person-running',
  'person-running'
];
// メニューを開いている間と写真モードの間に使える操作
const MENU_COMMANDS = ['menu', 'sit', 'crouch', 'jump', 'prone'];
const VIEW_ICONS = { [VIEW.FIRST]: 'eye', [VIEW.SECOND]: 'user', [VIEW.THIRD]: 'street-view' };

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
    // 近くの操作の案内と実行（false で行わない）。{ button, standButton, reach, seatedReach, seats }
    interaction: interactionOptions = {},
    joystick: joystickElements = {
      base: document.getElementById('joystick-base'),
      knob: document.getElementById('joystick-knob')
    },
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
  const { t, scene, camera, renderer, host, hooks, showToast, dialog, controls } = app;
  const pref = (key) => prefPrefix + key;
  const isBlocked = () => app.modal.isOpen() || blocked();

  // ---- エリア ----
  // 登録先 area のエリアの範囲に収める。今いるエリアは portal プラグインがあればそのエリア、なければ最初のエリア
  const portal = () => host.plugins.get('portal');
  const areas = createAreas(host, {
    current: () => portal()?.area(),
    next: () => portal()?.current()?.to ?? portal()?.area()
  });
  const bounds = boundsOption ?? (() => areas.bounds());

  // ---- プレイヤーとアバター ----
  const group = new THREE.Group();
  group.position.set(...spawn);
  scene.add(group);
  const avatar = createAvatarLoader({ scene, camera, renderer, parent: group, t, showToast, ...avatarOptions });

  // ---- キー入力 ----
  if (commands) {
    for (const [id, [key, label, keyGroup]] of Object.entries(KEYBINDS)) {
      if (host.registries.of('keybind').has(id) || keys[id] === null) continue;
      // keys[id] はキーの文字列か { key, label, group }（省略した値は既定のまま）
      const custom = typeof keys[id] === 'string' ? { key: keys[id] } : (keys[id] ?? {});
      host.registries.register('keybind', id, {
        key: key,
        label: t(`metaroom.player.keys.${label}`),
        group: t(`metaroom.player.keys.group.${keyGroup}`),
        ...custom
      });
    }
  }
  // keys に既定にない ID を { key, label, group } で渡すと、そのキー操作も登録する（crouch など、既定でキーのない操作）
  if (commands)
    for (const [id, value] of Object.entries(keys))
      if (!(id in KEYBINDS) && value?.key && !host.registries.of('keybind').has(id))
        host.registries.register('keybind', id, { group: t('metaroom.keys.group.other'), ...value });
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
  hooks.on('dialog:open', () => keyboard.releaseKeys());
  const joystick = joystickElements.base ? createJoystick(joystickElements.base, joystickElements.knob) : null;

  // ---- 視点 ----
  const view = createViewCamera({ camera, actor: group, ceiling, firstPersonFovKey: pref('first-person-fov') });
  const firstPerson = () => view.state.mode === VIEW.FIRST;
  addEventListener('resize', () => view.updateFov());
  const look = createLookInput({
    canvas: renderer.domElement,
    rotate: (dx, dy) => {
      view.setYaw(view.state.yaw - dx);
      view.setPitch(view.state.pitch + dy);
    },
    blocked: isBlocked,
    isPinching: () => pinch?.isPinching() ?? false,
    // クリックすると腕を振る。フック player:swing（判定）で止められる
    onClick: () => {
      if (!isBlocked() && !movement.isProne() && hooks.check('player:swing')) startSwing();
    },
    // Alt を押しながらのクリックは、フック input:alt-click（書き換え）で扱う。扱ったプラグインは true を返す
    onAltClick: (e) => hooks.applyFilters('input:alt-click', false, e),
    ...lookOptions,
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
  renderer.domElement.addEventListener('wheel', (e) => view.zoom(Math.exp(e.deltaY * 0.0012)), { passive: true });
  hooks.on('look:rotate', ({ dx, dy }) => {
    view.setYaw(view.state.yaw - dx);
    view.setPitch(view.state.pitch - dy);
  });
  // 透け眉（前髪越しに眉毛を見せる）と、1人称の腕の表示
  const display = {
    brow: loadPref(pref('brow-overlay'), false),
    arms: loadPref(pref('first-person-hands'), showArms),
    // 2人称・3人称で、顔をカメラの方へ向ける
    headLook: loadPref(pref('head-look'), true)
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
  // 片足が着くたびに pose.footstep(run, side) を呼び、フック player:footstep で知らせる（足音）
  const gait = createGait({
    onStep(run, side) {
      poseOptions.footstep?.(run, side);
      hooks.emit('player:footstep', run, side);
    }
  });
  const emote = createEmoteState();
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
    startEmote(emote, id, def, params);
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
    return {
      root: avatar.root,
      actor: group,
      rig: rig(),
      emote,
      crouch: movement.state.crouchBlend,
      deep: movement.state.deepCrouchBlend,
      prone: movement.state.proneBlend,
      tuck: movement.jumpTuck(),
      floor: !!sitState.seat?.floor,
      hipY: hipY(),
      height: avatar.height,
      hands: trackedHands,
      local: true,
      firstPersonSwing: isFirstPersonSwing(),
      ...poseOptions.context?.()
    };
  }
  // 姿勢を当てる。pose.apply で置き換えられる（相手のアバターにも使う）
  function applyPose(phase, walk, run, sprint, sit, dt, context = poseContext()) {
    if (context.local) shownHands.length = 0;
    const apply = poseOptions.apply ?? applyBodyPose;
    apply(phase, walk, run, sprint, sit, dt, { ...context, shownHands: context.local ? shownHands : null });
  }
  // 首の向き。1人称・伏せているときは動かさない。pose.lookAt() が位置を返せばそこを見る（調べている物など）。
  // なければ Webカメラで追跡した向きか、カメラの方を見る。全力で走るほど前を向く
  function lookTarget() {
    const bones = avatar.bones;
    if (!bones?.head) return { yaw: 0, pitch: 0 };
    const still = firstPerson() || movement.state.proneBlend > 0;
    const point = poseOptions.lookAt?.() ?? null;
    const target = still ? null : point ? point : display.headLook && !emote.id ? camera.position : null;
    let look = { yaw: 0, pitch: 0 };
    if (tracked.head && !firstPerson() && movement.state.proneBlend <= 0 && !point && !emote.id)
      look = clampHeadLook(tracked.head.yaw, tracked.head.pitch);
    else if (emote.id === 'swing' && !firstPerson()) look = { ...actions.swingFacing };
    else if (target) look = headLookToward(bones, group, target);
    const focus = emote.id === 'swing' ? 1 : 1 - gait.state.sprint * gait.state.walk;
    return { yaw: look.yaw * focus, pitch: look.pitch * focus };
  }
  // マルチプレイで送る顔の向き。1人称では自分の頭を動かさないため、視線（カメラの向き）から求める
  function sharedLook() {
    if (!firstPerson()) return { yaw: headLook.yaw, pitch: headLook.pitch };
    if (!avatar.bones?.head || movement.state.proneBlend > 0) return { yaw: 0, pitch: 0 };
    const wrap = (a) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
    const yaw = tracked.head ? tracked.head.yaw : display.headLook ? wrap(view.state.yaw - group.rotation.y) : 0;
    const pitch = tracked.head ? tracked.head.pitch : display.headLook ? view.state.pitch : 0;
    return clampHeadLook(yaw, pitch);
  }
  // 自分のアバターの毎フレームの更新（姿勢・首の向き・表情）は AvatarController が行う
  const controller = new AvatarController({
    resolveEmote,
    applyPose,
    local: { context: poseContext, lookTarget, look: headLook }
  });
  // 伏せたときに体が床に埋まらないよう持ち上げた量（m）
  let floorLift = 0;

  // ---- 移動・座る ----
  const sitState = createSitState();
  const { input: movementInput = {}, ...movementRest } = movementOptions;
  // 当たり判定と乗れる箱は、フック player:colliders・player:supports（書き換え）で加えられる
  const movement = createMovement({
    player: group,
    radius,
    world: {
      ceiling,
      clampToArea: (pos, r) => (areas.clamp(pos, r), true),
      ...world,
      colliders: () => hooks.applyFilters('player:colliders', [...(world?.colliders?.() ?? []), ...areas.colliders()]),
      supports: () => hooks.applyFilters('player:supports', [...(world?.supports?.() ?? []), ...areas.supports()])
    },
    avatarHeight: () => avatar.height,
    view: { firstPerson, secondPerson: () => view.state.mode === VIEW.SECOND, yaw: () => view.state.yaw },
    input: {
      // フック input:sprint（書き換え）で、ゲームコントローラーなどからも走れる
      sprintHeld: () =>
        keyboard.state.sprintHeld || keyboard.bindingHeld('sprint') || hooks.applyFilters('input:sprint', false),
      setSprintHeld: (on) => (keyboard.state.sprintHeld = on),
      sneakHeld: () => keyboard.bindingHeld('sneak'),
      showCrouch,
      showProne,
      ...movementInput
    },
    sitting: { state: sitState, standUp: () => sitting.standUp() },
    advanceGait: (dt, speed) => gait.advance(dt, speed),
    playFootstep: (run, side) => hooks.emit('player:footstep', run, side),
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
  });
  const hipY = () => (avatar.bones || avatar.defaultParts)?.hipY || avatar.height * 0.5;
  const sitting = createSitting({
    state: sitState,
    actor: group,
    seats,
    hipY,
    movement: {
      jumping: () => movement.jump.active,
      isProne: () => movement.isProne(),
      leaveProne: () => movement.leaveProne(),
      resolveCollisions: (pos) => movement.resolveCollisions(pos),
      advanceGait: (dt, speed) => gait.advance(dt, speed)
    },
    showToast,
    t,
    ...sittingOptions,
    // 座れるか（椅子なら player:sit、床なら seat が null）・立てるかはフック（判定）、
    // ほかの参加者が座っている椅子かはフック player:seat-occupied（書き換え）でも決められる
    canSit: (seat) => (sittingOptions.canSit?.(seat) ?? true) && hooks.check('player:sit', seat),
    canStand: () => (sittingOptions.canStand?.() ?? true) && hooks.check('player:stand'),
    isSeatOccupied: (seat) =>
      hooks.applyFilters('player:seat-occupied', sittingOptions.isSeatOccupied?.(seat) ?? false, seat)
  });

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
    t,
    showToast,
    onExpressions: setFaceTrackingWeights,
    onHeadPose: (pose) => (tracked.head = pose),
    onHands: (hands) => setTrackedHands(trackedHands, hands),
    mirrored: () => view.state.mode === VIEW.THIRD,
    ...faceTrackingOptions
  });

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
      if (run && !host.registries.of('command').has(id)) host.registries.register('command', id, run);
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
  let pinch = null;
  let viewButtonElement = null;
  let shownViewMode = null;
  if (inputOptions !== false) bindInput(inputOptions);
  function bindInput({ touchButtons = {}, viewButton = 'btn-view', photoButton = 'btn-photo' } = {}) {
    // 写真モードのボタン
    if (photoButton) document.getElementById(photoButton)?.addEventListener('click', () => photo.toggle());
    // 視点のボタン。押すと視点を切り替え、今の視点を表示する（updateCamera で更新する）
    viewButtonElement = viewButton ? document.getElementById(viewButton) : null;
    viewButtonElement?.addEventListener('click', () => view.cycle());
    // Esc はフック escape（書き換え）で、手前に開いているものを1つだけ閉じる。閉じたら true を返す
    hooks.filter('escape', (done) => done || (app.menu.state.open && (app.menu.back(), true)), { priority: 20 });
    hooks.filter('escape', (done) => done || (photo.state.active && (photo.toggle(), true)), { priority: 50 });
    // メニューを開いている間に使える操作。写真モードの間も、ほかの操作はそのまま使える。フック input:command（書き換え）で変えられる
    hooks.filter('input:command', (ok, id) => {
      // 画面を開いている間は部屋の操作をしない（Esc は閉じるために受け付ける）
      if (!ok || app.modal.isOpen()) return false;
      if (app.menu.state.open) return MENU_COMMANDS.includes(id);
      return true;
    });
    // 写真モードで Alt を離したときに、ブラウザーのメニューへ移らないようにする
    for (const type of ['keydown', 'keyup'])
      addEventListener(type, (e) => {
        if (e.key === 'Alt' && photo.state.active) e.preventDefault();
      });
    addEventListener('keydown', (e) => {
      // プラグインはフック input:keydown（判定）でキーを先に受け取れる。false を返すとここでは扱わない
      if (!hooks.check('input:keydown', e)) return;
      // ダイアログを開いている間は、そのダイアログと同じ ID の操作のキーで閉じる（インベントリのキーなど）
      if (dialog.isDialogOpen() && !e.repeat) {
        const id = Object.keys(bindings).find(
          (name) => matchesBinding(e.code, bindings[name]) && dialog.isDialogOpen(name)
        );
        if (id) {
          e.preventDefault();
          dialog.closeDialog();
          return;
        }
      }
      if (dialog.isDialogOpen() || e.repeat || keyboard.isTyping(e)) return;
      if (e.code === 'Escape') {
        look.hideCursor(false);
        hooks.applyFilters('escape', false);
        return;
      }
      if (look.prefersDrag && keyboard.isMovementKey(e.code) && !app.menu.state.open) look.hideCursor(true);
      controls.dispatch(e, (id) => hooks.applyFilters('input:command', true, id));
    });
    // 部屋の上で右クリックすると、操作 interact を実行する。フック input:interact-click（判定）で止められる
    const canvas = renderer.domElement;
    // 2本指のピンチでズームする
    pinch = createPinchZoom(canvas, (factor) => view.zoom(factor), { onEnd: () => look.cancel() });
    const isRoomClick = (e) => e.target === canvas || document.pointerLockElement === canvas;
    addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 2 || app.menu.state.open || !isRoomClick(e) || !hooks.check('input:interact-click', e)) return;
        e.preventDefault();
        runCommand('interact');
      },
      true
    );
    addEventListener('contextmenu', (e) => isRoomClick(e) && e.preventDefault(), true);
    // タッチ用のボタン。押すと同じ名前の操作を実行する
    const buttons = {
      jump: 'btn-touch-jump',
      sit: 'btn-touch-sit',
      prone: 'btn-touch-prone',
      crouch: 'btn-touch-crouch',
      ...touchButtons
    };
    // 座るボタンは、近くに椅子があればそこに座る（キーの sit は差し替えられるため、ここでは直接座る）
    const press = { sit: () => sitting.toggle() };
    for (const [id, elementId] of Object.entries(buttons))
      if (elementId)
        document.getElementById(elementId)?.addEventListener('click', () => (press[id] ? press[id]() : runCommand(id)));
  }
  function runCommand(id) {
    const command = host.registries.has('command') ? host.registries.of('command').get(id) : null;
    (typeof command === 'function' ? command : command?.run)?.();
  }
  // タッチのボタンに、深くしゃがんでいるか・横になっているかを出す
  function showCrouch(active) {
    const button = document.getElementById('btn-touch-crouch');
    if (button && button.getAttribute('aria-pressed') !== String(active))
      button.setAttribute('aria-pressed', String(active));
  }
  function showProne(active) {
    const button = document.getElementById('btn-touch-prone');
    if (!button) return;
    button.setAttribute('aria-pressed', String(active));
    button.textContent = t(active ? 'metaroom.player.touch.rise' : 'metaroom.player.touch.prone');
  }

  // ---- 近くの操作（調べる・座るなど） ----
  // 登録先 interactable から近くの操作を選び、案内のボタンに出す。操作 interact（右クリック・キー）で実行する。
  // 座っている間は、座ったまま使える操作（seatedOk）だけを、短い届く距離で選ぶ
  const interaction = interactionOptions === false ? null : createInteraction(interactionOptions);
  function createInteraction({
    button = 'btn-action',
    standButton = 'btn-sit-sub',
    reach = 1.5,
    seatedReach = 0.9,
    seats: seatActions = true
  } = {}) {
    const buttonElement = document.getElementById(button);
    const standElement = document.getElementById(standButton);
    const distanceTo = (target) => Math.hypot(target.x - group.position.x, (target.wz ?? target.z) - group.position.z);
    const icon = () =>
      bindings.interact ? keyCapIcon(keyLabel(bindings.interact)) : mouseRightIcon(t('metaroom.player.rightClick'));
    const finder = createActions({
      registries: host.registries,
      hooks,
      distanceTo,
      reach: () => (sitState.active ? seatedReach : reach),
      accept: (action) => (!sitState.active || action.seatedOk) && hooks.applyFilters('action:accept', true, action),
      // 椅子へ歩いている間・座る途中・立つ途中は、操作を選ばない
      canAct: () => !isBlocked() && (!sitState.active || sitState.phase === 'seated') && hooks.check('action:enabled'),
      onChange(action) {
        if (!buttonElement) return;
        if (action) renderActionPrompt(buttonElement, icon(), action.verb, action.name);
        buttonElement.classList.toggle('hidden', !action);
      }
    });
    buttonElement?.addEventListener('click', () => finder.run());
    if (!host.registries.of('command').has('interact'))
      host.registries.register('command', 'interact', () => finder.run());
    // 座っている間は「立つ」のボタンを出す
    const showStandKey = () =>
      standElement &&
      renderActionPrompt(standElement, keyCapIcon(keyLabel(bindings.sit)), t('metaroom.player.menu.stand'));
    showStandKey();
    hooks.on('keys:change', showStandKey);
    standElement?.addEventListener('click', () => sitState.active && sitting.standUp());
    // 椅子（seats）に座る操作
    if (seatActions)
      host.registries.register('interactable', 'seats', {
        action: () =>
          seats().map((seat) => ({
            target: seat,
            margin: 0.1,
            verb: t('metaroom.player.menu.sit'),
            name: seat.label ?? '',
            available: () => group.position.y <= 0 && hooks.check('player:sit', seat),
            run: () => sitting.sitDown(seat)
          }))
      });
    return {
      ...finder,
      distanceTo,
      update() {
        const action = finder.update();
        const showStand = sitState.phase === 'seated' && !isBlocked();
        if (standElement && standElement.classList.contains('hidden') === showStand)
          standElement.classList.toggle('hidden', !showStand);
        return action;
      }
    };
  }

  // ---- アクションメニュー ----
  // メニューを閉じたら視点のポインターロックを戻し、移動のキーはメニューの数字キーの処理から除く
  hooks.on('menu:relock', () => void look.requestLock());
  hooks.filter('menu:movement-key', (moving, code) => moving || keyboard.isMovementKey(code));
  if (menu) registerMenu();
  function registerMenu() {
    const label = (key) => t(`metaroom.player.menu.${key}`);
    host.menu.add('root', () => [
      {
        label: label('expression'),
        icon: 'face-smile',
        order: 10,
        // 表情（ブレンドシェイプ）を持つアバターのときだけ出す
        visible: () => availableExpressions().length > 0,
        children: () => {
          const active = getActiveExpression();
          const list = availableExpressions().map(({ id, label: name }) => ({
            label: name,
            icon: EXPRESSION_ICONS[id] ?? 'face-smile',
            active: id === active,
            run: () => setExpression(id)
          }));
          if (active) list.push({ label: label('reset'), icon: 'rotate-left', run: () => setExpression(active) });
          return list;
        }
      },
      {
        label: label('emotes'),
        icon: 'hand',
        order: 20,
        visible: () => (emotes()?.entries().length ?? 0) > 0,
        children: () =>
          emotes()
            .entries()
            .map(([id, def]) => ({
              label: def.label,
              icon: def.icon,
              active: emote.id === id,
              run: () => playEmote(id, def)
            }))
      },
      {
        label: label('speed'),
        icon: 'person-running',
        order: 30,
        children: () =>
          movement.SPEED_LEVELS.map((level, i) => ({
            label: level.label,
            icon: SPEED_ICONS[i],
            active: movement.state.speedLevel === i,
            run: () => movement.setSpeedLevel(i)
          }))
      },
      {
        label: label('view'),
        icon: 'video',
        order: 40,
        children: () => [
          ...[VIEW.FIRST, VIEW.SECOND, VIEW.THIRD].map((mode) => ({
            label: t(`metaroom.player.view.${mode}`),
            icon: VIEW_ICONS[mode],
            active: view.state.mode === mode,
            run: () => view.setMode(mode)
          })),
          { label: label('photo'), icon: 'camera', run: () => photo.toggle() }
        ]
      },
      {
        label: label('avatar'),
        icon: 'user-gear',
        order: 50,
        visible: () => avatar.availableParts().length > 0,
        children: () => [
          {
            label: label('parts'),
            icon: 'hat-cowboy',
            children: () =>
              avatar.availableParts().map((part) => ({
                label: part.label,
                icon: part.visible ? 'eye' : 'eye-slash',
                active: part.visible,
                run: () => avatar.togglePart(part.index)
              }))
          }
        ]
      },
      // プラグインは host.menu.add('tools', ...) で「ツール」に項目を加える
      { label: label('tools'), icon: 'toolbox', order: 60, menu: 'tools' }
    ]);
    // メニューからはその場の床に座る
    host.menu.add('tools', () => [
      {
        label: label(sitState.active ? 'stand' : 'sit'),
        icon: 'chair',
        order: 10,
        run: () => (sitState.active ? sitting.standUp() : sitting.sitOnFloor())
      },
      {
        label: label(keyboardLock.state.locked ? 'fullscreenExit' : 'fullscreen'),
        icon: keyboardLock.state.locked ? 'compress' : 'expand',
        order: 80,
        dialog: true,
        run: toggleFullscreen
      }
    ]);
  }

  // ---- 設定画面 ----
  if (settings) {
    host.settings.add({
      id: 'view',
      order: settingsOrder,
      label: t('metaroom.player.settings.view'),
      icon: 'eye',
      items: () => [
        {
          type: 'range',
          label: t('metaroom.player.settings.fov'),
          min: 50,
          max: 90,
          step: 1,
          value: view.firstPersonFov,
          set: (v) => view.setFirstPersonFov(Number(v)),
          format: (v) => `${v}°`
        },
        { type: 'toggle', label: t('metaroom.player.settings.hands'), value: () => display.arms, set: setArms },
        {
          type: 'range',
          label: t('metaroom.player.settings.sensitivity'),
          min: 0.2,
          max: 3,
          step: 0.1,
          value: () => look.state.sensitivity,
          set: (v) => look.setSensitivity(v),
          format: (v) => `×${v.toFixed(1)}`
        },
        {
          type: 'toggle',
          label: t('metaroom.player.settings.invertY'),
          value: () => look.state.invertY,
          set: () => look.toggleInvertY()
        },
        {
          type: 'select',
          label: t('metaroom.player.settings.touchUi'),
          options: Object.fromEntries(
            ['auto', 'on', 'off'].map((mode) => [mode, t(`metaroom.player.settings.touchUi.${mode}`)])
          ),
          value: () => touchUi.state.mode,
          set: (mode) => touchUi.setMode(mode)
        }
      ]
    });
    host.settings.add({
      id: 'avatar',
      order: settingsOrder + 1,
      label: t('metaroom.player.settings.avatar'),
      icon: 'user',
      items: () => [
        {
          type: 'toggle',
          label: t('metaroom.player.settings.blink'),
          value: getAutoBlinkEnabled,
          set: () => toggleAutoBlink()
        },
        {
          type: 'toggle',
          label: t('metaroom.player.settings.headLook'),
          value: () => display.headLook,
          set: toggleHeadLook
        },
        {
          type: 'toggle',
          label: t('metaroom.player.settings.brow'),
          value: () => display.brow,
          set: toggleBrowOverlay
        },
        {
          type: 'toggle',
          label: t('metaroom.player.settings.webcam'),
          note: t('metaroom.player.settings.webcamNote'),
          value: faceTracking.enabled,
          set: () => faceTracking.toggle()
        }
      ]
    });
  }

  // ---- 毎フレーム ----
  // 移動の入力（キー・バーチャルスティック。input:move フックでゲームコントローラーなども加わる）
  function readMove() {
    let forward = 0;
    let right = 0;
    if (!isBlocked()) {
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
    interaction?.update();
    gait.blend(dt, moving, moving ? gait.state.speed : 0);
    if (emote.id) {
      // face を持つ動作は、その位置の方へ体を向ける（座っているとき・伏せているとき・歩いているときは向かない）
      const face = emote.def.face;
      if (face && !sitState.active && movement.state.proneBlend === 0 && gait.state.walk < 0.1) {
        const yaw = Math.atan2(face.x - group.position.x, face.z - group.position.z);
        const diff = THREE.MathUtils.euclideanModulo(yaw - group.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
        group.rotation.y += diff * Math.min(1, dt * 10);
      }
      advanceEmote(emote, dt);
    }
    const { walk, run, sprint, cycle } = gait.state;
    try {
      controller.update(dt, { pose: [sitState.blend, 0, 0, 0, walk, run, sprint, cycle] });
      if (avatar.vrm && !isFirstPersonSwing()) avatar.vrm.update(dt);
      floorLift = movement.state.proneBlend && avatar.root ? keepAboveFloor(avatar.root, group) : 0;
      poseError = null;
    } catch (error) {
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
      avatar.vrm?.update(dt);
    } catch (error) {
      console.error('First person avatar update failed', error);
    }
  }

  // カメラは、今いるエリアの範囲（camera.margin だけ外まで）に収める。エリアがなければ bounds の少し内側
  let cameraDt = 0;
  const defaultClamp = (pos) => {
    if (areas.current()) {
      const b = areas.cameraBounds(cameraDt);
      pos.x = THREE.MathUtils.clamp(pos.x, b.minX, b.maxX);
      pos.z = THREE.MathUtils.clamp(pos.z, b.minZ, b.maxZ);
      pos.y = THREE.MathUtils.clamp(pos.y, 0.1, ceiling - 0.1);
      return;
    }
    const b = bounds();
    pos.x = THREE.MathUtils.clamp(pos.x, b.minX + 0.1, b.maxX - 0.1);
    pos.z = THREE.MathUtils.clamp(pos.z, b.minZ + 0.1, b.maxZ - 0.1);
    pos.y = THREE.MathUtils.clamp(pos.y, 0.1, ceiling - 0.1);
  };
  const eye = new THREE.Vector3();
  // 目の高さ（しゃがむ・伏せると下がる）から、視点ごとにカメラを置く。
  // 写真モードでは、ジャンプ・スニークのキーでカメラを上下に動かす（床から天井の手前まで）。
  // view.hideAvatar() が true の間はアバターを隠し、view.override(dt) が true を返せばカメラを置かない
  function updateCamera(dt) {
    cameraDt = dt;
    if (viewButtonElement && shownViewMode !== view.state.mode) {
      shownViewMode = view.state.mode;
      viewButtonElement.textContent = t('metaroom.player.viewButton', {
        mode: t(`metaroom.player.view.${shownViewMode}`)
      });
    }
    if (avatar.root) avatar.root.visible = !firstPerson() && !viewOptions.hideAvatar?.() && hooks.check('view:avatar');
    const crouchDrop = avatar.root ? Math.min(0, avatar.root.position.y - floorLift) : 0;
    const prone = THREE.MathUtils.smoothstep(movement.state.proneBlend, 0, 1);
    const eyeY = THREE.MathUtils.lerp(avatar.height * 0.9 + crouchDrop, 0.26, prone) + floorLift;
    // 1人称で伏せるときは、目を頭の位置（腰より前）へ送る
    const headForward = firstPerson() ? (avatar.height * 0.9 - hipY()) * prone : 0;
    if (photo.state.active) {
      const base = group.position.y + eyeY;
      // photo.maxHeight: カメラを上げられる高さ（m）。省略すると天井の 0.2 m 下
      const top = photoOptions.maxHeight ?? (Number.isFinite(ceiling) ? ceiling - 0.2 : base + 2);
      photo.lift(
        Number(keyboard.bindingHeld('jump')) - Number(keyboard.bindingHeld('sneak')),
        dt,
        0.15 - base,
        top - base
      );
    }
    eye.set(
      group.position.x + photo.state.shift.x + Math.sin(group.rotation.y) * headForward,
      group.position.y + eyeY + photo.state.lift,
      group.position.z + photo.state.shift.z + Math.cos(group.rotation.y) * headForward
    );
    // フック view:override（書き換え）: プラグインがカメラを置いたときは true を返す（モニターの前へ寄せるなど）
    if (viewOptions.override?.(dt) || hooks.applyFilters('view:override', false, dt)) return;
    // 1人称で拾う物などを見る動作の間は、視線をそちらへ寄せる
    const target = firstPerson() && !photo.state.active && emote.def?.viewTarget?.();
    view.update({
      head: eye,
      baseY: group.position.y + photo.state.lift,
      height: avatar.height,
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
  function render(renderCamera = camera) {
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
    movement.updateCrouchJump(dt, !hooks.check('player:height'));
    let moving = false;
    // 写真モードでは、移動キーでカメラを動かす（キー photoAvatar を押している間は本人を動かす）
    if (photo.state.active && !photo.state.movesAvatar && !keyboard.bindingHeld('photoAvatar'))
      photo.move(move.forward, move.right, dt);
    else moving = movement.updatePlayerMovement(dt, move);
    const walkingToSeat = sitting.update(dt, moving);
    return sitState.active ? walkingToSeat : moving && !movement.jump.active;
  }

  // 移動・ポーズ・カメラ・描画をまとめて行う。app.start((dt) => player.update(dt)) で使う
  // フック player:before-update（通知）は移動の前、player:walking（書き換え）で歩行のポーズにするかを変え、
  // player:update（通知）は移動の後に呼ぶ。camera:update（判定）が false の間はカメラを置かない（VR など）。
  // render:camera（書き換え）で描画に使うカメラを変え、player:render（通知）は描画の直前に呼ぶ
  function update(dt) {
    hooks.emit('player:before-update', dt);
    const moving = hooks.applyFilters('player:walking', step(dt), dt);
    hooks.emit('player:update', dt, moving);
    updatePose(dt, moving);
    if (hooks.check('camera:update')) updateCamera(dt);
    updateFirstPersonPose(dt);
    const renderCamera = hooks.applyFilters('render:camera', camera);
    areas.updateVisibility();
    hooks.emit('player:render', renderCamera);
    updateBrows();
    render(renderCamera);
    return { camera: renderCamera, rendered: true };
  }

  const api = {
    group,
    areas,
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
    poseContext,
    applyPose,
    resolveEmote,
    isSharedEmote,
    playEmote,
    startSwing,
    isFirstPersonSwing,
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
    update
  };
  // プラグインの context から context.player で使えるようにする
  app.provide?.('player', api);
  return api;
}
