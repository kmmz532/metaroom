// プレイヤー（自分のアバターと、移動・座る・視点・写真・入力）をまとめて作る。
// createMetaroom の戻り値 app を受け取り、このフォルダーの部品を組み合わせて、毎フレームの更新の順序を決める。
// 部品ごとのオプションは、同じ名前のオプションで上書きできる。
//
//   const player = createPlayer(app, { world, seats, bounds, ceiling });
//   app.start(); // 毎フレームの更新（autoUpdate）とタッチ操作要素（touchControls）は既定でオン。
//   // 自分で app.start((dt) => player.update(dt)) と渡す場合は autoUpdate: false にする（二重更新になる）
//
// 操作は command・keybind のレジストリに登録する（commands: false で登録しない）。
// 設定画面には「表示」「アバター」の項目を加える（settings: false で加えない）。
import * as THREE from 'three';
import { setFaceTrackingWeights } from '@metaroom/avatar/avatar-expression-state.js';
import { updateBrowOverlays } from '../avatar/brow-overlay.js';
import { createFaceTracking } from '../avatar/face-tracking.js';
import { createFirstPersonArms } from '../avatar/first-person.js';
import { createFacePreview } from './face-preview.js';
import { createAvatarActions } from '../avatar/actions.js';
import { AvatarController } from '../avatar/avatar-controller.js';
import {
  applyEmoteAim,
  createTrackedHands,
  rigHipY,
  setTrackedHands,
  stopEmote
} from '../avatar/pose.js';
import { createKeyboardInput } from '../input/keyboard.js';
import { matchesBinding } from '../input/key-bindings.js';
import { createKeyboardLock, createLookInput, createTouchUi } from '../input/look.js';
import { createJoystick } from '../input/touch.js';
import { ensureTouchControls } from '../input/touch-controls.js';
import { AvatarEntity } from './avatar-entity.js';
import { createSpatialQuery } from './spatial.js';
import { createSurroundings } from './surroundings.js';
import { createPhotoMode } from './photo.js';
import { createDisplaySettings } from './display-settings.js';
import { createLocalCharacter } from './local-character.js';
import { createFullscreenToggle, registerPlayerCommands } from './player-commands.js';
import { createPlayerEmotes } from './player-emotes.js';
import { bindPlayerInput } from './player-input.js';
import { createPlayerPose } from './player-pose.js';
import { createHeadLook } from './head-look.js';
import { registerKeybinds } from './keybinds.js';
import { createLocalAvatar } from './local-avatar.js';
import { createPlayerCamera } from './player-camera.js';
import { createPlayerInteraction } from './player-interaction.js';
import { createRenderActivity } from './render-activity.js';
import { registerPlayerMenu } from './player-menu.js';
import { registerPlayerSettings } from './player-settings.js';
import { createInputModes } from './input-modes.js';
import { createRoomWarmup } from '../world/area-warmup.js';
import { createRooms } from '../world/areas.js';
import { createRoomCameraCutaway } from '../world/camera-cutaway.js';
import { createHeldAim } from './held-aim.js';
import { createPointerHover } from './pointer-hover.js';
import { VIEW, createViewCamera } from './view-camera.js';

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
    next: () => portal()?.current()?.to ?? portal()?.room(),
    change(id) {
      if (!portal()) return false;
      portal().setRoom(id);
      return true;
    }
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
  avatar = createLocalAvatar({ app, parent: group, pref, options: avatarOptions });

  // 標準アバター（avatar.defaultModels）の読み込みと保管アバターの復元は自動で始める。
  // avatar: { restore: false } で止めて、player.avatar.restore() を自分で呼ぶ形にもできる
  if (avatarOptions.restore !== false) void avatar.restore();

  // ---- キー入力 ----
  if (commands) registrationDisposers.push(...registerKeybinds({ host, t, keys, interaction: interactionOptions !== false }));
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
  // 描画を止めている間に、外から位置や向きを変えられたら描き直す
  const drawnPosition = group.position.clone();
  let drawnYaw = group.rotation.y;
  hookDisposers.push(hooks.on('simulation:tick', () => {
    if (!group.position.equals(drawnPosition) || group.rotation.y !== drawnYaw) app.invalidate?.();
  }));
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
    onPrimaryStart: (e) => hooks.applyFilters('input:primary-start', false, e, group.position),
    onPrimaryEnd: () => hooks.emit('input:primary-end'),
    ...lookOptions,
    sensitivity: lookSensitivity ?? lookOptions.sensitivity,
    // フック look:enabled（判定）で、視点を回さない間を決められる（モニターや選択画面を開いている間など）
    blocked: () => isBlocked() || app.menu.state.open || lookOptions.blocked?.() || !hooks.check('look:enabled'),
    onLockChange(locked) {
      if (locked) document.body.classList.remove('top-bar-visible');
      pointerHover.update();
      lookOptions.onLockChange?.(locked);
    }
  });
  // ポインターロックしている間の照準。1人称では常に、ほかの視点では押せる物がある面を狙う間に出す
  const crosshair =
    inputOptions !== false && inputOptions.crosshair !== false
      ? document.body.appendChild(Object.assign(document.createElement('div'), { className: 'crosshair' }))
      : null;
  const pointerHover = createPointerHover({
    canvas: renderer.domElement, hooks, crosshair, firstPerson, listen, body: group.position,
    locked: () => look.locked(),
    enabled: () => !isBlocked() && !app.menu.state.open && !lookOptions.blocked?.() && !photo.state.active &&
      !renderer.xr?.isPresenting && hooks.check('look:enabled')
  });
  const touchUi = createTouchUi();
  listen(renderer.domElement, 'wheel', (e) => {
    // 量は画素の単位にそろえる（deltaMode 1 は行、2 はページ）
    const amount = e.deltaY * [1, 33, 400][e.deltaMode];
    if (!hooks.applyFilters('input:wheel', false, amount)) view.zoom(Math.exp(amount * 0.0012));
  }, { passive: true });
  hookDisposers.push(hooks.on('look:rotate', ({ dx, dy }) => rotateView(dx, dy)));
  const { display, toggleBrowOverlay, toggleHeadLook, setArms } = createDisplaySettings({ t, showToast, pref, showArms });
  const firstPersonArms = createFirstPersonArms(avatar);
  // 1人称に切り替えた瞬間に止まらないよう、腕のシェーダーを先に用意する
  hookDisposers.push(hooks.on('avatar:change', () => { app.prepareShaders?.(firstPersonArms.samples()); }));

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
  const { emotes, resolveEmote, isSharedEmote, playEmote, startSwing, reachFor, isFirstPersonSwing } = createPlayerEmotes({
    host, actions, actor: group, avatar, headLook, heldAim, firstPerson, character: () => character
  });
  const { poseContext, remotePoseContext, applyPose } = createPlayerPose({
    hooks, actor: group, avatar, rig, hipY: () => hipY(), heldAim, trackedHands, shownHands, firstPerson, isFirstPersonSwing,
    character: () => character, options: poseOptions
  });
  const { lookTarget, sharedLook } = createHeadLook({
    hooks, camera, actor: group, avatar, view, firstPerson, display, tracked, emote: () => emote, gait: () => gait,
    prone: () => movement.state.proneBlend > 0, swingFacing: actions.swingFacing, lookAt: poseOptions.lookAt, headLook
  });
  // しゃがみ・走りのキーを、押している間だけ有効にするか（hold）、押すたびに切り替えるか（toggle）
  const inputModes = createInputModes();
  // 自分のアバターの毎フレームの更新（姿勢・首の向き・表情）は AvatarController が行う
  const controller = new AvatarController({
    resolveEmote,
    applyPose,
    local: { context: poseContext, lookTarget, look: headLook, vrm: () => avatar.vrm }
  });
  // 物を操作したら、その場所へ手を伸ばす。フック player:reach（判定）で止められる
  hookDisposers.push(hooks.on('object:use', ({ at, hand, object, action }) => {
    if (!renderer.xr?.isPresenting && hooks.check('player:reach', { object, action })) reachFor(at, { hand });
  }));
  const activity = createRenderActivity(app);
  // 伏せたときに体が床に埋まらないよう持ち上げた量（m）
  let floorLift = 0;

  // ---- 移動・座る ----
  const hipY = () => rigHipY(avatar.bones || avatar.defaultParts, avatar.height);
  const { colliders, supports, currentSeats, during } = createSurroundings({ host, hooks, rooms, world, seats });
  const spatial = createSpatialQuery({ actor: group, supports });
  const { character, collisions } = createLocalCharacter({
    app, actor: group, avatar, radius, rooms, world, ceilingAt, colliders, supports, currentSeats, spatial, hipY, resolveEmote,
    view, firstPerson, keyboard, joystick, inputModes, isBlocked, movesCamera: () => movesCamera(),
    movementOptions, sittingOptions, footstep: (run, side) => poseOptions.footstep?.(run, side)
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
    canTake: () => !renderer.xr?.isPresenting && !renderer.getContext?.().isContextLost(),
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

  // ---- キー・Esc・右クリック・タッチのボタン ----
  const keyboardLock = createKeyboardLock();
  const toggleFullscreen = createFullscreenToggle({ keyboard, keyboardLock, showToast, t });
  if (commands)
    registrationDisposers.push(...registerPlayerCommands({
      host, movement, sitting, view, photo, toggleBrowOverlay, toggleFullscreen, overrides: typeof commands === 'object' ? commands : {}
    }));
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
            colliders: collisions,
            during,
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

  // 初期位置に移動する。行き先は、フック player:respawn で変えられる
  const home = { position: [...spawn], yaw: group.rotation.y, room: null };
  const stopHome = hooks.on('room:enter', ({ id }) => { home.room ??= id; stopHome(); }); // 最初に入った部屋
  hookDisposers.push(stopHome);
  function respawn() {
    const { position, yaw, room } = hooks.applyFilters('player:respawn', { ...home });
    stopEmote(emote);
    sitting.reset();
    movement.resetPosture();
    if (room !== null && rooms.get(room) && room !== rooms.currentId()) rooms.enter(room);
    group.position.set(...position);
    group.rotation.y = yaw;
    app.invalidate?.();
  }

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
      toggleFullscreen,
      respawn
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
      activity.hold('local-presentation', active);
      floorLift = controller.floorLift;
      poseError = null;
    } catch (error) {
      activity.hold('local-presentation', false);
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

  const { updateCamera } = createPlayerCamera({
    hooks, actor: group, avatar, rig, rooms, view, photo, keyboard, emote, movement, playerInput, firstPerson, hipY, bounds,
    ceiling, ceilingAt, clampCamera, movesCamera, floorLift: () => floorLift, options: viewOptions, maxPhotoHeight: photoOptions.maxHeight
  });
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
    if (arms) return firstPersonArms.render(draw, shownHands);
    return draw();
  }

  listen(renderer.domElement, 'webglcontextrestored', roomWarmup.restart);

  // 1フレーム分を進める。戻り値は歩いているかどうか（歩行のポーズに使う）
  function step(dt, move = readMove()) {
    // フック player:height（判定）が false の間は、しゃがみ・ジャンプで高さを変えない（ドアをくぐる間など）
    const busy = !hooks.check('player:height');
    const aside = movesCamera();
    if (aside) photo.move(move.forward, move.right, dt);
    return during(() => character.step(dt, aside ? null : move, busy));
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
    activity.hold('local-player-movement', movementActive);
    hooks.emit('player:update', dt, moving);
    updatePose(dt, moving);
    activity.wakeIn('local-auto-blink', controller.nextAutoBlinkIn());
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
      view.state.mode === VIEW.THIRD && !photo.state.active && !renderer.xr?.isPresenting,
      app.scene
    );
    app.renderDistance?.useRoom(currentRoom);
    renderCamera.updateWorldMatrix?.(true, false);
    pointerHover.update();
    hooks.emit('player:render', renderCamera);
    updateBrows();
    roomWarmup.update(dt);
    drawnPosition.copy(group.position);
    drawnYaw = group.rotation.y;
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
    seats: currentSeats, // 今いる部屋の椅子の一覧
    colliders: collisions, // 移動で使用する当たり判定の一覧
    photo,
    facePreview,
    faceTracking,
    emote,
    gait,
    headLook,
    trackedHands,
    handDirection: null, // コントローラーなどで、右手が指している向き（世界座標。なければ null）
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
    respawn, // 初期位置に移動する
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
    stopPresentationActivity: activity.stop,
    stopRoomWarmup: () => roomWarmup.dispose(),
    dispose() {
      if (disposed) return false;
      disposed = true;
      const failures = [];
      const attempt = (fn) => {
        try { fn(); } catch (error) { failures.push(error); }
      };
      attempt(activity.stop);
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
      attempt(() => pointerHover.dispose());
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
