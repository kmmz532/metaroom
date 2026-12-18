// 部屋にいる1人分の共通基盤。自分のプレイヤー・ほかの参加者・AIの仲間のすべてに使う。
// 3者で違うのは入力と出力だけとし、移動・姿勢・着席・歩行・エモートの状態と手順はここにまとめる。
//
//   入力  step(dt, move, busy)    操作やAIが決めた移動 { forward, right, speed?, turnRate?, dt? }（配列なら順に進める）
//         act(id, params)         続けたい動作。前と同じ間は始め直さない / playEmote(id, def, params): 必ず始める
//         receive(state, at)      通信で届いた { p: [x, y, z, 向き], pose, action }。以後は follow(dt) で追う
//   出力  pose()・action()        アバターの姿勢と、ほかの参加者へ送る動作（どの入力でも同じ形）
//         place(ref)・render(ref, dt, action)   アバター（{ actor, controller }）の位置と、姿勢・表情の更新
//
// 毎フレームの順は step（または follow）→ animate → render とする。follow の後の animate は不要。
import * as THREE from 'three';
import { advanceEmote, createEmoteState, createGait, followBlend, startEmote, stopEmote } from '../avatar/pose.js';
import { nextRemoteFootstep } from '../multiplayer/remote-footsteps.js';
import { dampHeading, motionBlend, wrapAngle } from '../util.js';
import { createMovement } from './movement.js';
import { createSitState, createSitting } from './sitting.js';

const TELEPORT_DISTANCE = 4; // m。通信が0.5秒ほど途切れて走った距離より長くする
const FACE_RATE = 10;
const PHASE_AHEAD = 0.3; // 秒。次の状態が届くまで、歩行の位相を先へ進める時間の上限
const PHASE_WINDOW = 0.5; // 秒。足の運びの速さを求める期間。届く間隔のばらつきをならす
const noop = () => {};

// 部屋の座標での向き（dx, dz）を、視点を持たない人物の移動の入力にする
export function worldMove(dx, dz, options = {}) {
  const length = Math.hypot(dx, dz) || 1;
  return { forward: dz / length, right: -dx / length, ...options };
}

// 操作する人がいない人物の既定。自分のプレイヤーは player.js がすべて渡す
const UNATTENDED = {
  radius: 0.25,
  world: { ceiling: Infinity, clampToArea: () => true, colliders: () => [], supports: () => [] },
  avatarHeight: () => 1.6,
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
  hipY = () => 0.8,
  resolveEmote = () => null,
  onStep = noop,
  movement: movementOptions = {},
  sitting: sittingOptions = {}
} = {}) {
  const gait = createGait({ onStep });
  const emote = createEmoteState();
  const sitState = createSitState();
  const movement = createMovement({
    ...UNATTENDED,
    player: actor,
    playFootstep: onStep,
    sitting: { state: sitState, standUp: () => sitting.standUp() },
    advanceGait: (dt, speed) => gait.advance(dt, speed),
    ...movementOptions
  });
  const sitting = createSitting({
    state: sitState,
    actor,
    hipY,
    movement: {
      jumping: () => movement.jump.active,
      isProne: () => movement.isProne(),
      leaveProne: () => movement.leaveProne(),
      resolveCollisions: (pos) => movement.resolveCollisions(pos),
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
  let received = null; // 最後に届いた状態 { position, heading, pose, action, at }
  let shownPose = null; // 届いた姿勢へ滑らかに近づけている値
  let phaseRate = 0; // 届いた歩行の位相から求めた、足の運びの速さ（rad/s）
  let phases = []; // 最近届いた歩行の位相 [{ at, cycle }]。cycle は一周しても 0 に戻さない値
  let sinceReceive = 0;
  const footsteps = {};
  function receive({ p, pose, action }, at = performance.now()) {
    const first = !received;
    if (pose) trackPhase(pose[7], at);
    sinceReceive = 0;
    received = { position: { x: p[0], y: p[1], z: p[2] }, heading: p[3], pose: pose ?? received?.pose ?? null, action, at };
    if (first) snap();
    const side = nextRemoteFootstep(footsteps, action?.steps, at);
    if (side !== null) onStep(received.pose?.[5] ?? 0, side);
  }
  function trackPhase(phase, at) {
    const last = phases.at(-1);
    const elapsed = last ? (at - last.at) / 1000 : 0;
    const moved = last ? wrapAngle(phase - last.cycle - phaseRate * elapsed) + phaseRate * elapsed : 0;
    // 歩き始め・停止・長い途切れでは、前の速さを引き継がない
    if (!last || elapsed > PHASE_WINDOW || Math.abs(wrapAngle(phase - last.cycle)) < 1e-6) {
      phases = [{ at, cycle: phase }];
      phaseRate = 0;
      return;
    }
    phases.push({ at, cycle: last.cycle + moved });
    while (phases.length > 2 && at - phases[0].at > PHASE_WINDOW * 1000) phases.shift();
    const seconds = (at - phases[0].at) / 1000;
    // まとめて届いた直後は期間が短すぎるため、速さを変えない
    if (seconds > 0.04) phaseRate = Math.max(0, (phases.at(-1).cycle - phases[0].cycle) / seconds);
  }
  function snap() {
    actor.position.copy(received.position);
    actor.rotation.y = received.heading;
  }
  function follow(dt) {
    if (!received) return;
    const { position, heading, pose } = received;
    // 部屋の移動などで離れた場所へ移ったときは、壁を抜けて滑らないようすぐに移す
    if (actor.position.distanceToSquared(position) > TELEPORT_DISTANCE ** 2) snap();
    actor.position.lerp(position, motionBlend(dt, 12));
    actor.rotation.y = dampHeading(actor.rotation.y, heading, dt, 12);
    if (!pose) return;
    shownPose ??= pose.slice();
    for (let i = 0; i < 7; i++) shownPose[i] = followBlend(shownPose[i], pose[i], dt);
    // 歩行の位相は、届いた値へ追い付くだけでは足が速くなったり遅くなったりするため、次が届くまで同じ速さで進める
    sinceReceive += dt;
    const ahead = phaseRate * Math.min(sinceReceive, PHASE_AHEAD);
    const step = sinceReceive < PHASE_AHEAD ? phaseRate * dt : 0;
    const error = wrapAngle(pose[7] + ahead - shownPose[7] - step);
    // 歩いている間は、ずれを少しずつ直す（足が逆に回ったり、急に速くなったりしないようにする）
    // 次の状態がしばらく届かない間は、その場で待つ
    const correction = phaseRate ? THREE.MathUtils.clamp(error * motionBlend(dt, 5), -step / 2, step / 2) : error * motionBlend(dt, 12);
    shownPose[7] += step + correction;
  }

  // ---- 出力 ----
  // [着席, しゃがみ, 深いしゃがみ, 伏せ, 歩行, 走行, 全力, 歩行の位相]。姿勢がまだ届いていなければ null
  function pose() {
    if (received) return shownPose;
    const { crouchBlend, deepCrouchBlend, proneBlend } = movement.state;
    return gait.pose(sitState.blend, crouchBlend, deepCrouchBlend, proneBlend);
  }
  function action() {
    if (received) return received.action;
    return {
      steps: Math.floor(gait.state.cycle / Math.PI) >>> 0,
      id: emote.id,
      params: emote.params,
      t: emote.t,
      blend: emote.blend,
      floor: Boolean(sitState.seat?.floor),
      tuck: movement.jumpTuck()
    };
  }
  // action() の時刻からの経過（秒）。届いた動作は、次に届くまで時間だけを進める
  const actionAge = () => (received ? Math.max(0, (performance.now() - received.at) / 1000) : 0);
  function place(ref) {
    const target = ref.actor || ref.root;
    target.position.copy(actor.position);
    target.rotation.y = actor.rotation.y;
  }
  function render(ref, dt, shownAction = action() ?? {}) {
    ref.controller.update(dt, { pose: pose(), action: shownAction, actionAge: actionAge() });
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
    place,
    render
  };
}
