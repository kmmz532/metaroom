// 自分の Character（移動・姿勢・着席・歩行・エモート）を、入力・部屋・フックに接続する
import { createCharacter } from './character.js';
import { showCrouchButton, showProneButton } from './player-input.js';
import { VIEW } from './view-camera.js';

//   movementOptions・sittingOptions: createPlayer の movement・sitting / footstep(run, side): 片足が着くたびに呼ぶ
//   戻り値の collisions() は、移動で使用する当たり判定の一覧
export function createLocalCharacter({
  app, actor, avatar, radius, rooms, world, ceilingAt, colliders, supports, currentSeats, spatial, hipY, resolveEmote,
  view, firstPerson, keyboard, joystick, inputModes, isBlocked, movesCamera, movementOptions, sittingOptions, footstep
}) {
  const { t, host, hooks, showToast } = app;
  // 移動・姿勢・着席・歩行・エモートは、ほかの参加者やAIと共通の createCharacter が扱い、ここでは入力と条件を渡す
  const { input: movementInput = {}, ...movementRest } = movementOptions;
  // 当たり判定と乗れる箱は、フック player:colliders・player:supports（書き換え）で加えられる
  // 床の種類（足音を変える）は、フック floor:surface（書き換え）で部屋が答える
  const emitFootstep = (run, side) =>
    hooks.emit('player:footstep', run, side, hooks.applyFilters('floor:surface', null, actor.position));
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
        !movesCamera() && (character.sitState.active ? inputModes.reset('sneak', keyboard.bindingHeld('sneak')) : inputModes.read('sneak', keyboard.bindingHeld('sneak'))),
      showCrouch: showCrouchButton,
      showProne: (active) => showProneButton(active, t),
      ...movementInput
    },
    onTurn: (turn) => view.setYaw(view.state.yaw + turn), // 乗っている物が回ったら、視点も回す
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
  const characterSitting = {
    seats: currentSeats,
    spatial,
    showToast,
    t,
    ...sittingOptions,
    onSeated: (seat) => hooks.emit('player:seated', seat, actor.position.clone()),
    onStood: (seat) => hooks.emit('player:stood', seat, actor.position.clone()),
    // 座れるか（椅子なら player:sit、床なら seat が null）・立てるかはフック（判定）、
    // ほかの参加者が座っている椅子かはフック player:seat-occupied（書き換え）でも決められる
    canSit: (seat) => (sittingOptions.canSit?.(seat) ?? true) && hooks.check('player:sit', seat),
    canStand: () => (sittingOptions.canStand?.() ?? true) && hooks.check('player:stand'),
    isSeatOccupied: (seat) =>
      hooks.applyFilters('player:seat-occupied', sittingOptions.isSeatOccupied?.(seat) ?? false, seat)
  };
  const character = createCharacter({
    actor,
    hipY,
    body: () => ({ rig: avatar.bones, root: avatar.root }),
    resolveEmote,
    // 片足が着くたびに pose.footstep(run, side) を呼び、フック player:footstep で知らせる（足音）
    onStep(run, side) {
      footstep(run, side);
      emitFootstep(run, side);
    },
    movement: characterMovement,
    sitting: characterSitting
  });
  return { character, collisions: () => characterMovement.world.colliders() };
}
