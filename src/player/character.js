// 部屋にいる1人分の共通基盤。自分のプレイヤー・ほかの参加者・AIの仲間のすべてに使う。
// 3者で違うのは入力と出力だけとし、移動・姿勢・着席・歩行・エモートの状態と手順はここにまとめる。
//
//   入力  step(dt, move, busy)    操作やAIが決めた移動 { forward, right, speed?, turnRate?, dt? }（配列なら順に進める）
//         act(id, params)         続けたい動作。前と同じ間は始め直さない / playEmote(id, def, params): 必ず始める
//         receive(state, at)      通信で届いた { p: [x, y, z, 向き], pose, action, time }。以後は follow(dt) で追う。
//                                 time は送り手の時計（ミリ秒）
//   出力  pose()・action()        アバターの姿勢と、ほかの参加者へ送る動作（どの入力でも同じ形）
//         place(ref)・render(ref, dt, action)   アバター（{ actor, controller }）の位置と、姿勢・表情の更新。
//                                 体の寸法（hipY・body・身長）は、省略すると place に渡したアバターから求める
//
// 毎フレームの順は step（または follow）→ animate → render とする。follow の後の animate は不要。
import * as THREE from 'three';
import { advanceEmote, createEmoteState, createGait, rigHipY, startEmote, stopEmote } from '../avatar/pose.js';
import { createPlayback } from '../avatar/playback.js';
import { nextRemoteFootstep } from '../avatar/footsteps.js';
import { wrapAngle } from '../util.js';
import { createMovement } from './movement.js';
import { createSitState, createSitting } from './sitting.js';

const TELEPORT_DISTANCE = 4; // m。届いた状態の間がこれより離れていれば、途中を滑らせない
const FACE_RATE = 10;
const noop = () => {};

// 部屋の座標での向き（dx, dz）を、視点を持たない人物の移動の入力にする
export function worldMove(dx, dz, options = {}) {
  const length = Math.hypot(dx, dz) || 1;
  return { forward: dz / length, right: -dx / length, ...options };
}

// 操作する人がいない人物の既定。自分のプレイヤーは player.js がすべて渡す
const UNATTENDED = {
  radius: 0.25,
  world: { ceiling: Infinity, clampToRoom: () => true, colliders: () => [], supports: () => [] },
  view: { firstPerson: () => false, secondPerson: () => false, yaw: () => 0 },
  input: { sprintHeld: () => false, setSprintHeld: noop, sneakHeld: () => false, showCrouch: noop, showProne: noop },
  canChangePosture: () => true,
  canLieDown: () => true,
  hooks: { applyFilters: (_name, value) => value },
  controllers: { values: () => [] },
  showToast: noop,
  t: (key) => key
};

export function createCharacter({
  actor = new THREE.Group(),
  // 体の寸法 { rig, root } と股関節の高さ。省略すると、place で最後に渡したアバターから求める
  hipY,
  body,
  resolveEmote = () => null,
  onStep = noop,
  // 届いた状態の表示位置を決める。動く物に乗っている人を、その物の今の位置に合わせるときに渡す
  locate = ({ position, heading }) => ({ position, heading }),
  movement: movementOptions = {},
  sitting: sittingOptions = {},
  now = () => performance.now()
} = {}) {
  let placed = null;
  const placedRig = () => placed?.controller?.rig ?? placed?.rig;
  hipY ??= () => (placed ? rigHipY(placedRig(), placed.height) : 0.8);
  body ??= () => (placed ? { rig: placedRig(), root: placed.root } : null);
  const gait = createGait({ onStep });
  const emote = createEmoteState();
  const sitState = createSitState();
  const movement = createMovement({
    ...UNATTENDED,
    avatarHeight: () => placed?.height ?? 1.6,
    player: actor,
    playFootstep: onStep,
    sitting: { state: sitState, standUp: () => sitting.standUp() },
    advanceGait: (dt, speed, slope) => gait.advance(dt, speed, slope),
    ...movementOptions
  });
  const sitting = createSitting({
    state: sitState,
    actor,
    hipY,
    body,
    movement: {
      jumping: () => movement.jump.active,
      isProne: () => movement.isProne(),
      leaveProne: () => movement.leaveProne(),
      resolveCollisions: (pos, footY) => movement.resolveCollisions(pos, footY),
      getSupportHeight: (pos, step) => movement.getSupportHeight(pos, step),
      advanceGait: (dt, speed) => gait.advance(dt, speed)
    },
    ...sittingOptions
  });

  // ---- 入力: 操作・AI ----
  // 1フレーム分を進め、歩いているか（歩行のポーズに使う）を返す。move が null なら移動しない。
  // busy はドアをくぐるなど、しゃがみ・ジャンプで高さを変えない間
  function step(dt, move, busy = false) {
    movement.updateCrouchJump(dt, busy);
    let moving = false;
    for (const leg of move ? [move].flat() : []) moving = movement.updatePlayerMovement(leg.dt ?? dt, leg) || moving;
    const walkingToSeat = sitting.update(dt, moving);
    return sitState.active ? walkingToSeat : moving && !movement.jump.active;
  }
  function playEmote(id, def = resolveEmote(id), params = null) {
    startEmote(emote, id, def, params);
  }
  let requested = { id: null, params: null };
  function act(id = null, params = null) {
    if (requested.id === id && (requested.params === params || JSON.stringify(requested.params) === JSON.stringify(params))) return;
    requested = { id, params };
    const def = id ? resolveEmote(id, params ?? {}) : null;
    if (def) startEmote(emote, id, def, params);
    else stopEmote(emote);
  }
  // 歩行とエモートを進める。moving は step の戻り値
  function animate(dt, moving) {
    gait.blend(dt, moving, moving ? gait.state.speed : 0);
    if (!emote.id) return;
    // face を持つ動作は、その位置の方へ体を向ける（座っているとき・伏せているとき・歩いているときは向かない）
    const { face } = emote.def;
    if (face && !sitState.active && movement.state.proneBlend === 0 && gait.state.walk < 0.1) {
      const yaw = Math.atan2(face.x - actor.position.x, face.z - actor.position.z);
      actor.rotation.y += wrapAngle(yaw - actor.rotation.y) * Math.min(1, dt * FACE_RATE);
    }
    advanceEmote(emote, dt);
  }
  // 離れた場所へ移したときに、前の場所での姿勢と動きを残さない
  function reset() {
    sitting.reset();
    movement.resetPosture();
    gait.reset();
  }

  // ---- 入力: 通信 ----
  let received = null; // 最後に届いた状態 { position, heading, pose, action, at, time }
  let shown = null; // 表示している状態 { pose, action, age }。届いたものより少し遅れる
  let shownAt = now();
  let remoteSlope = 0; // 届いた位置の上下から推定した勾配（slope が届かない相手用）
  let realtimeFollow = false;
  const playback = createPlayback({ now });
  const footsteps = {};
  function receive({ p, pose, action, time = now() }, at = now()) {
    const first = !received;
    received = { position: { x: p[0], y: p[1], z: p[2] }, heading: p[3], pose: pose ?? received?.pose ?? null, action, at, time };
    playback.push(received);
    if (first) show(received, received, 0, 0);
  }
  function show(from, to, mix, age) {
    from = { ...from, ...locate(from) };
    to = { ...to, ...locate(to) };
    const { x, y, z } = to.position;
    // 部屋の移動などで離れた場所へ移ったときは、壁を抜けて滑らないよう、着いた時刻にすぐ移す
    const jump = Math.hypot(x - from.position.x, y - from.position.y, z - from.position.z) > TELEPORT_DISTANCE;
    const k = jump ? 0 : mix;
    actor.position.copy(from.position).lerp(to.position, k);
    actor.rotation.y = from.heading + wrapAngle(to.heading - from.heading) * k;
    const pose = from.pose && to.pose ? from.pose.map((v, i) => (i === 7 ? v + phaseStep(v, to.pose[7]) * k : v + (to.pose[i] - v) * k)) : from.pose;
    const horizontal = Math.hypot(to.position.x - from.position.x, to.position.z - from.position.z);
    const segmentSlope = jump || horizontal < 0.02 ? 0 : THREE.MathUtils.clamp((to.position.y - from.position.y) / horizontal, -1, 1);
    shown = { pose, action: from.action, age, slope: segmentSlope };
    shownAt = now();
  }
  // 歩行の位相は進む方へ変える。半周を超えて進んだ分を、逆向きの動きにしない
  function phaseStep(from, to) {
    const step = wrapAngle(to - from);
    return step < -0.1 ? step + Math.PI * 2 : step;
  }
  function follow(dt, realtime = false) {
    realtimeFollow = realtime;
    const current = realtime ? playback.advanceTo() : playback.advance(dt);
    if (!current) return;
    show(current.from, current.to, current.mix, current.age);
    remoteSlope = THREE.MathUtils.damp(remoteSlope, shown?.slope ?? 0, 7, dt);
    for (const { action, pose, time } of current.advanced) {
      const side = nextRemoteFootstep(footsteps, action?.steps, time);
      if (side !== null) onStep(pose?.[5] ?? 0, side);
    }
    return current.from !== current.to;
  }

  // ---- 出力 ----
  // [着席, しゃがみ, 深いしゃがみ, 伏せ, 歩行, 走行, 全力, 歩行の位相]。姿勢がまだ届いていなければ null
  function pose() {
    if (shown) return shown.pose;
    const { crouchBlend, deepCrouchBlend, proneBlend } = movement.state;
    return gait.pose(sitState.blend, crouchBlend, deepCrouchBlend, proneBlend);
  }
  function action() {
    // slope は階段の動き用。届いていればそれを、なければ位置から推定した勾配を使う
    if (shown) return { ...shown.action, slope: Number.isFinite(shown.action?.slope) ? shown.action.slope : remoteSlope };
    return {
      slope: gait.state.slope,
      steps: Math.floor(gait.state.cycle / Math.PI) >>> 0,
      id: emote.id,
      params: emote.params,
      t: emote.t,
      blend: emote.blend,
      floor: Boolean(sitState.seat?.floor),
      sitHeight: sitState.active && !sitState.seat?.floor ? sitState.hipHeight : 0,
      tuck: movement.jumpTuck()
    };
  }
  // action() の時刻からの経過（秒）。届いた動作は、次に届くまで時間だけを進める
  const actionAge = () =>
    shown ? shown.age + (realtimeFollow ? Math.max(0, now() - shownAt) / 1000 : 0) : 0;
  function place(ref) {
    placed = ref;
    const target = ref.actor || ref.root;
    target.position.copy(actor.position);
    target.rotation.y = actor.rotation.y;
  }
  function render(ref, dt, shownAction = action() ?? {}) {
    return ref.controller.update(dt, { pose: pose(), action: shownAction, actionAge: actionAge() });
  }

  return {
    actor,
    gait,
    emote,
    sitState,
    movement,
    sitting,
    step,
    act,
    playEmote,
    animate,
    reset,
    receive,
    follow,
    received: () => received,
    pose,
    action,
    actionAge,
    place,
    render
  };
}
