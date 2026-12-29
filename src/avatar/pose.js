// アバターの姿勢の計算（歩行・走行・座る・しゃがむ・伏せる・ジャンプ・エモート・手の追跡・首の向き）。
// どの関数も、対象のボーン（rig）と体（actor）を引数で受け取り、アプリの状態には触れない。
//
// 角度は歩行の関節角度の文献値を目安にしている
// （股関節: 屈曲約30°・伸展約10°、膝: 遊脚期に最大約60°、腕振り: 約±15°）
import * as THREE from 'three';
import { clampHeldAim, heldTarget } from './held.js';
import { applyHeadPose, applyJointPose, childJoint, footLift, lyingHeight, pitchFoot, resetExtremities } from './joint-pose.js';

export const DEG = Math.PI / 180;

const tmpSwingQuat = new THREE.Quaternion();
// rig の関節（{ bone, axis, baseQuat }）を、基準の姿勢から axis まわりに angle だけ回す
export function setJoint(entry, angle) {
  if (!entry) return;
  tmpSwingQuat.setFromAxisAngle(entry.axis, angle);
  entry.bone.quaternion.copy(entry.baseQuat).premultiply(tmpSwingQuat);
}

// 歩行周期（足が着いた瞬間を0、次に同じ足が着く瞬間を1とする）ごとの関節角度。屈曲（前へ振る）を正とする。
// 歩行: 股関節は接地時に約25°屈曲し、蹴り出しで約10°伸展、膝は遊脚期に最大約60°
// 走行: 立脚期は周期の約35%と短く、その後は両足が浮く。股関節は遊脚期に約40°（小走り）〜60°（走る）屈曲し、
//       膝は遊脚期の中ごろに約90〜110°曲がる。肘は約90°に曲げたまま、肩から腕を振る
const GAIT_KEYS = {
  walk: {
    hip: [
      [0, 25],
      [0.5, -10],
      [0.62, -5],
      [0.85, 30],
      [1, 25]
    ],
    knee: [
      [0, 5],
      [0.15, 15],
      [0.4, 5],
      [0.72, 60],
      [0.97, 5],
      [1, 5]
    ]
  },
  run: {
    hip: [
      [0, 28],
      [0.35, -12],
      [0.55, 15],
      [0.85, 'peak'],
      [1, 28]
    ],
    knee: [
      [0, 22],
      [0.15, 40],
      [0.35, 15],
      [0.6, 'peak'],
      [0.92, 30],
      [1, 22]
    ]
  }
};
// キーフレームの間を滑らかに補間する。'peak' の箇所は、速さに応じた最大値に置き換える
function sampleGait(keysList, u, peak) {
  for (let i = 1; i < keysList.length; i++) {
    const [u1, v1] = keysList[i];
    if (u <= u1) {
      const [u0, v0] = keysList[i - 1];
      const k = THREE.MathUtils.smoothstep((u - u0) / (u1 - u0), 0, 1);
      return THREE.MathUtils.lerp(v0 === 'peak' ? peak : v0, v1 === 'peak' ? peak : v1, k);
    }
  }
  return keysList[keysList.length - 1][1];
}
// runAmt: 0 で歩行、1 で走行。sprintAmt: 走行の強さ（小走り 0 〜 全力 1）
// extra: プラグインが足す股関節・膝の角度（度）。階段の振り上げなど、
// 特定の地形に合わせた動きはプラグイン側がここへ渡す（Core は地形を知らない）
export function legAngles(u, runAmt, sprintAmt, extra = null) {
  const hipPeak = THREE.MathUtils.lerp(42, 60, sprintAmt);
  const kneePeak = THREE.MathUtils.lerp(90, 110, sprintAmt);
  let hip = THREE.MathUtils.lerp(
    sampleGait(GAIT_KEYS.walk.hip, u, 0),
    sampleGait(GAIT_KEYS.run.hip, u, hipPeak),
    runAmt
  );
  let knee = THREE.MathUtils.lerp(
    sampleGait(GAIT_KEYS.walk.knee, u, 0),
    sampleGait(GAIT_KEYS.run.knee, u, kneePeak),
    runAmt
  );
  if (extra) {
    hip += Number(extra.hip) || 0;
    knee += Number(extra.knee) || 0;
  }
  return { hip: hip * DEG, knee: knee * DEG };
}
// 右脚でボールを蹴る動き（phase は0〜1）。脚を後ろへ引き、KICK_CONTACT で足がボールに当たり、前へ振り抜いて戻す
export const KICK_CONTACT = 0.42;
const KICK_KEYS = {
  hip: [
    [0, 0],
    [0.28, -28],
    [KICK_CONTACT, 24],
    [0.6, 62],
    [1, 0]
  ],
  knee: [
    [0, 0],
    [0.28, 75],
    [KICK_CONTACT, 18],
    [0.6, 8],
    [1, 0]
  ]
};
// weight は、歩行などの姿勢からこの動きへ置き換える割合
export function kickPose(phase) {
  const p = THREE.MathUtils.clamp(Number(phase) || 0, 0, 1);
  return {
    hip: sampleGait(KICK_KEYS.hip, p, 0) * DEG,
    knee: sampleGait(KICK_KEYS.knee, p, 0) * DEG,
    weight: THREE.MathUtils.smoothstep(p, 0, 0.15) * (1 - THREE.MathUtils.smoothstep(p, 0.75, 1))
  };
}
// 足がボールに当たるときの、腰からつま先までの前後の距離（m）。太もも・すねは脚の長さの半分ずつとみなす
export function kickReach(hipY = 0.8, height = 1.6) {
  const { hip, knee } = kickPose(KICK_CONTACT);
  return (hipY / 2) * (Math.sin(hip) + Math.sin(hip - knee)) + height * 0.09;
}
// 座った姿勢。椅子は太ももを水平にし、床は膝を立てて両手ですねを抱える（三角座り）。
export const SIT_POSE = {
  chair: { hip: 88 * DEG, knee: 90 * DEG, upperArm: 22 * DEG, lowerArm: 45 * DEG },
  floor: { upperArm: 28 * DEG, lowerArm: 20 * DEG, lean: 10 * DEG }
};
// 床に座ったときの、床から股関節までの高さ（立ったときの股関節の高さに対する割合）
export const FLOOR_SIT_HEIGHT = 0.12;
// 床に座ったときの、股関節から足首までの前後の距離（立ったときの股関節の高さに対する割合）
const FLOOR_FOOT_DISTANCE = 0.5;
// 三角座りの脚の角度。足首を腰の手前に置き、脚の長さの配分から股関節と膝の曲げを求める
export function floorLegs({ thigh, ankle } = DEFAULT_LEG) {
  const shin = 1 - thigh - ankle;
  const x = FLOOR_FOOT_DISTANCE;
  const y = ankle - FLOOR_SIT_HEIGHT; // 股関節から見た足首の高さ
  const reach = THREE.MathUtils.clamp(Math.hypot(x, y), Math.abs(thigh - shin) + 0.01, thigh + shin - 0.01);
  const angle = (a, b, c) => Math.acos(THREE.MathUtils.clamp((a * a + b * b - c * c) / (2 * a * b), -1, 1));
  const hip = Math.PI / 2 + Math.atan2(y, x) + angle(thigh, reach, shin);
  const knee = Math.PI - angle(thigh, shin, reach);
  return { hip, knee, foot: hip - knee };
}
// 伏せた姿勢。頭の側を少し高くし、背中を反らせて胸を起こす
const PRONE_TILT = 82 * DEG;
const PRONE_ARCH = 14 * DEG;

// 椅子に座ったときの脚の角度。足の裏が床に着くよう、床から股関節までの高さ height と、
// 太ももの長さ thigh・足首の高さ ankle（いずれも立ったときの股関節の高さに対する割合）から求める。
// 低い座面ではすねを前へ出し、足りなければ膝を上げる。高い座面では太ももを下げ、届かなければ足を浮かせる。
// foot は足の裏を水平に保つための足首の角度
const DEFAULT_LEG = { thigh: 0.48, ankle: 0.1 };
const SHIN_FORWARD_MAX = 32 * DEG;
const THIGH_LOWEST = 55 * DEG;
const THIGH_DANGLING = 65 * DEG; // 足が床に届かない高さの座面での角度
const THIGH_HIGHEST = 125 * DEG;
// offset は実測した足の高さのずれを補正する量（chairFit）
export function chairLegs(seatHeight, { thigh, ankle } = DEFAULT_LEG, offset = 0) {
  const height = seatHeight + offset;
  const { hip: level } = SIT_POSE.chair;
  if (!(height > 0)) return { hip: level, knee: SIT_POSE.chair.knee, foot: 0 };
  const shin = 1 - thigh - ankle;
  const angle = (cos) => Math.acos(THREE.MathUtils.clamp(cos, -1, 1));
  const spare = height - ankle - shin; // すねを垂直にしたときに、膝から股関節までに残る高さ
  if (spare >= thigh * Math.cos(level)) {
    // 太ももを限界まで下げても足が届かなければ、座面に沿わせて足を浮かせる
    const beyond = (spare - offset) / thigh - Math.cos(THIGH_LOWEST);
    const hip = beyond > 0 ? THREE.MathUtils.lerp(THIGH_LOWEST, THIGH_DANGLING, Math.min(1, beyond / 0.1)) : Math.max(THIGH_LOWEST, angle(spare / thigh));
    return { hip, knee: hip, foot: 0 };
  }
  const forwardAt = (hip) => angle((height - ankle - thigh * Math.cos(hip)) / shin);
  let forward = Math.min(SHIN_FORWARD_MAX, forwardAt(level));
  const hip = THREE.MathUtils.clamp(angle((height - ankle - shin * Math.cos(forward)) / thigh), level, THIGH_HIGHEST);
  // 膝を上げても足りないほど低ければ、すねをさらに前へ出す
  if (hip === THIGH_HIGHEST) forward = Math.max(forward, forwardAt(hip));
  return { hip, knee: hip - forward, foot: forward };
}
// 立ったときの股関節の高さに対する、太ももの長さと足首の高さの割合。脚の長さの配分はモデルごとに異なる
const legShares = new WeakMap();
export function legShare(rig, hipY) {
  const cached = legShares.get(rig);
  if (cached?.hipY === hipY) return cached; // 読み込みの途中や身長の変更で変わる
  const hip = rig.leftUpperLeg?.bone;
  const knee = rig.leftLowerLeg?.bone;
  if (!hip || !knee || !(hipY > 0)) return DEFAULT_LEG;
  const [from, to] = [new THREE.Vector3(), new THREE.Vector3()];
  const thigh = THREE.MathUtils.clamp(hip.getWorldPosition(from).distanceTo(knee.getWorldPosition(to)) / hipY, 0.25, 0.6);
  const foot = childJoint(knee);
  const shin = foot ? knee.getWorldPosition(from).distanceTo(foot.getWorldPosition(to)) / hipY : 0.42;
  const share = { hipY, thigh, ankle: THREE.MathUtils.clamp(1 - thigh - shin, 0.04, 0.35) };
  legShares.set(rig, share);
  return share;
}

// chairLegs の計算と実際の足の高さとの差（モデルごとの関節の位置の違いによる）を、座り終えた姿勢で測って補正する
const chairFits = new WeakMap(); // rig → { hipY, height, offset, rounds }
const CHAIR_FIT_ROUNDS = 3;
const CHAIR_FIT_MAX = 0.12;
function chairFit(rig, hipY, height) {
  const cached = chairFits.get(rig);
  if (cached?.hipY === hipY && cached.height === height) return cached;
  const fit = { hipY, height, offset: 0, rounds: 0 };
  chairFits.set(rig, fit);
  return fit;
}
function refineChairFit(fit, rig, root) {
  if (fit.rounds >= CHAIR_FIT_ROUNDS) return;
  const lift = footLift(rig, root);
  if (lift === null) return;
  fit.rounds++;
  const gap = lift / fit.hipY - (1 - fit.height); // 床から足までの高さ（股関節の高さに対する割合）
  fit.offset = THREE.MathUtils.clamp(fit.offset + gap, -CHAIR_FIT_MAX, CHAIR_FIT_MAX);
}

// ---- 歩行の位相と、歩く・走る・全力の混ぜ具合 ----
// onStep(runBlend, side) は片足が着くたびに呼ぶ（足音に使う）
export function createGait({ onStep = () => {} } = {}) {
  const state = { cycle: 0, walk: 0, run: 0, sprint: 0, speed: 0, slope: 0 };
  return {
    state,
    pose(sit = 0, crouch = 0, deep = 0, prone = 0) {
      return [sit, crouch, deep, prone, state.walk, state.run, state.sprint, state.cycle];
    },
    reset() {
      Object.assign(state, { cycle: 0, walk: 0, run: 0, sprint: 0, speed: 0, slope: 0 });
    },
    // 1周期（2歩）で進む距離は速いほど長くなる
    // slope は今の地面の勾配（上りが正）。瞬間に跳ねないよう滑らかに追う。使い方はプラグイン側が決める
    advance(dt, speed, slope = 0) {
      state.speed = speed;
      state.slope = THREE.MathUtils.damp(state.slope, THREE.MathUtils.clamp(Number(slope) || 0, -1, 1), 7, dt);
      const stride = 0.9 + 0.4 * speed;
      const before = Math.floor(state.cycle / Math.PI);
      state.cycle += dt * speed * ((Math.PI * 2) / stride);
      const after = Math.floor(state.cycle / Math.PI);
      if (after !== before) onStep(state.run, after % 2 === 0 ? -1 : 1);
    },
    // 歩いているか（walking）と今の速さ（speed、m/s）から、それぞれの混ぜ具合を滑らかに変える
    blend(dt, walking, speed) {
      if (!walking) state.slope = THREE.MathUtils.damp(state.slope, 0, 7, dt);
      state.walk = THREE.MathUtils.damp(state.walk, walking ? 1 : 0, 10, dt);
      state.run = THREE.MathUtils.damp(state.run, THREE.MathUtils.smoothstep(speed, 2.4, 2.9), 6, dt);
      state.sprint = THREE.MathUtils.damp(state.sprint, THREE.MathUtils.smoothstep(speed, 3.0, 4.2), 6, dt);
    }
  };
}

// 届いた姿勢の割合（0〜1）を滑らかに追う。近づいたら目標と同じ値にする。
// 0 にならずに残ると、伏せ終えた後も伏せている扱いが続き、エモートの腕などが動かない
export function followBlend(value, target, dt) {
  const next = THREE.MathUtils.damp(value, target, 15, dt);
  return Math.abs(next - target) < 1e-3 ? target : next;
}

// ---- エモート ----
// state は { id, def, t, blend, params }。def は emotes プラグインの定義と同じ形
export function createEmoteState() {
  return { id: null, def: null, t: 0, blend: 0, params: null };
}
export function startEmote(state, id, def, params = null) {
  Object.assign(state, { id, def, params, t: 0, blend: 0 });
}
export function stopEmote(state) {
  Object.assign(state, { id: null, def: null, t: 0, blend: 0, params: null });
}
// t 秒の時点で通常の動きと混ぜる割合。始めと終わりは blendTime（既定 0.25秒）かけて変える
export function emoteBlend({ duration, blendTime = 0.25 }, t) {
  return Math.max(0, Math.min(1, t / blendTime, (duration - t) / blendTime));
}
// 時間を進める
export function advanceEmote(state, dt) {
  if (!state.id) return;
  state.t += dt;
  state.blend = emoteBlend(state.def, state.t);
  if (state.t >= state.def.duration) stopEmote(state);
}
// 右手の握り具合（0: 開く 〜 1: 握る）
export function emoteGrip(emote) {
  if (!emote?.def?.grip) return 0;
  return emote.def.grip(emote.t) * emote.blend;
}
// 上体の前傾（ラジアン）としゃがむ量（0〜1）
export function emoteBody(emote) {
  if (!emote?.def?.body) return { lean: 0, crouch: 0 };
  const { lean = 0, crouch = 0 } = emote.def.body(emote.t);
  return { lean: lean * DEG * emote.blend, crouch: crouch * emote.blend };
}

// ---- ボーンの向きの操作 ----
const IDENTITY_QUAT = new THREE.Quaternion();
const aimTmp = {
  from: new THREE.Vector3(),
  to: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  body: new THREE.Quaternion()
};
// 世界座標での回転 q をボーンに加える。親の座標系への変換は行列で行う。
// FBX には左右反転（負のスケール）を含む階層があり、クォータニオンへの分解では回転の向きが逆になるため
const boneTmp = {
  m: new THREE.Matrix4(),
  p: new THREE.Matrix4(),
  pInv: new THREE.Matrix4(),
  local: new THREE.Matrix4()
};
export function rotateBoneWorld(bone, q) {
  if (!bone?.isObject3D || !bone.parent?.isObject3D || !q ||
      ![q.x, q.y, q.z, q.w].every(Number.isFinite) ||
      ![bone.quaternion.x, bone.quaternion.y, bone.quaternion.z, bone.quaternion.w].every(Number.isFinite) ||
      q.lengthSq() < 1e-8) return false;
  bone.parent.updateWorldMatrix(true, false);
  if (!bone.parent.matrixWorld.elements.every(Number.isFinite)) return false;
  boneTmp.p.copy(bone.parent.matrixWorld).setPosition(0, 0, 0);
  const determinant = boneTmp.p.determinant();
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-10) return false;
  boneTmp.pInv.copy(boneTmp.p).invert();
  boneTmp.m.makeRotationFromQuaternion(q.clone().normalize());
  // 親の座標系での回転 = 親⁻¹ × q × 親。これを今のローカル回転に掛ける
  boneTmp.local.makeRotationFromQuaternion(bone.quaternion);
  boneTmp.local.premultiply(boneTmp.p).premultiply(boneTmp.m).premultiply(boneTmp.pInv);
  if (!boneTmp.local.elements.every(Number.isFinite)) return false;
  const next = new THREE.Quaternion().setFromRotationMatrix(boneTmp.local).normalize();
  if (![next.x, next.y, next.z, next.w].every(Number.isFinite)) return false;
  bone.quaternion.copy(next);
  // 子孫の行列は、getWorldPosition などで読むときと描画の前に計算されるため、ここでは更新しない（髪の揺れものなどで数が多い）
  bone.updateWorldMatrix(false, false);
  return true;
}
// bone から child への向きを、世界座標の direction へ近づける。weight は 0〜1（0 なら今の姿勢のまま）
export function aimBoneWorld(bone, child, direction, weight) {
  if (!bone?.isObject3D || !child?.isObject3D || !direction?.isVector3 ||
      !Number.isFinite(weight) || weight <= 0 ||
      ![direction.x, direction.y, direction.z].every(Number.isFinite) || direction.lengthSq() < 1e-10) return false;
  bone.getWorldPosition(aimTmp.from);
  child.getWorldPosition(aimTmp.to);
  if (![aimTmp.from.x, aimTmp.from.y, aimTmp.from.z, aimTmp.to.x, aimTmp.to.y, aimTmp.to.z].every(Number.isFinite)) return false;
  const current = aimTmp.to.sub(aimTmp.from);
  if (current.lengthSq() < 1e-10) return false;
  current.normalize();
  aimTmp.q.setFromUnitVectors(current, direction.clone().normalize());
  aimTmp.q.slerp(IDENTITY_QUAT, 1 - THREE.MathUtils.clamp(weight, 0, 1));
  if (![aimTmp.q.x, aimTmp.q.y, aimTmp.q.z, aimTmp.q.w].every(Number.isFinite)) return false;
  return rotateBoneWorld(bone, aimTmp.q);
}
// dir はアバター基準の向き（[x, y, z]）
export function aimBone(bone, child, dir, weight, actor) {
  actor.getWorldQuaternion(aimTmp.body);
  aimTmp.dir.set(dir[0], dir[1], dir[2]).applyQuaternion(aimTmp.body);
  aimBoneWorld(bone, child, aimTmp.dir, weight);
}

const handIk = {
  shoulder: new THREE.Vector3(),
  elbow: new THREE.Vector3(),
  wrist: new THREE.Vector3(),
  axis: new THREE.Vector3(),
  bend: new THREE.Vector3(),
  direction: new THREE.Vector3()
};
// 上腕と前腕の長さを保ったまま、手首を target（世界座標）へ近づける。bendHint は肘を曲げる向き
export function reachHand(upper, lower, hand, target, weight, bendHint) {
  if (!upper?.isObject3D || !lower?.isObject3D || !hand?.isObject3D ||
      !target?.isVector3 || !Number.isFinite(weight) || weight <= 0 ||
      ![target.x, target.y, target.z].every(Number.isFinite)) return false;
  const { shoulder, elbow, wrist, axis, bend, direction } = handIk;
  if (![upper, lower, hand].every(object => {
    for (let node = object; node; node = node.parent) {
      if (![node.position.x, node.position.y, node.position.z,
        node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w,
        node.scale.x, node.scale.y, node.scale.z].every(Number.isFinite)) return false;
    }
    return true;
  })) return false;
  upper.getWorldPosition(shoulder);
  lower.getWorldPosition(elbow);
  hand.getWorldPosition(wrist);
  if (![shoulder, elbow, wrist].every(point => [point.x, point.y, point.z].every(Number.isFinite))) return false;
  const arm = shoulder.distanceTo(elbow);
  const forearm = elbow.distanceTo(wrist);
  axis.copy(target).sub(shoulder);
  const distance = axis.length();
  if (![arm, forearm, distance].every(Number.isFinite) || arm < 1e-5 || forearm < 1e-5 || distance < 1e-5) return false;
  const minReach = Math.abs(arm - forearm) + 1e-6;
  const maxReach = Math.max(minReach, arm + forearm - 1e-6);
  const reach = THREE.MathUtils.clamp(distance, minReach, maxReach);
  if (!Number.isFinite(reach) || reach < 1e-8) return false;
  axis.normalize();
  if (bendHint?.isVector3) bend.copy(bendHint);
  else if (Array.isArray(bendHint)) bend.set(...bendHint);
  else bend.copy(elbow).sub(shoulder);
  if (![bend.x, bend.y, bend.z].every(Number.isFinite)) return false;
  bend.addScaledVector(axis, -bend.dot(axis));
  if (bend.lengthSq() < 1e-8) {
    if (Math.abs(axis.y) < 0.95) bend.set(0, -1, 0);
    else bend.set(1, 0, 0);
    bend.addScaledVector(axis, -bend.dot(axis));
  }
  if (bend.lengthSq() < 1e-10) return false;
  // 上腕と前腕の長さを保ったまま、肘の位置を求める。
  const along = (arm * arm - forearm * forearm + reach * reach) / (2 * reach);
  const offset = Math.sqrt(Math.max(0, arm * arm - along * along));
  if (![along, offset].every(Number.isFinite)) return false;
  direction.copy(axis).multiplyScalar(along).addScaledVector(bend.normalize(), offset);
  if (![direction.x, direction.y, direction.z].every(Number.isFinite)) return false;
  aimBoneWorld(upper, lower, direction, weight);
  lower.getWorldPosition(elbow);
  if (![elbow.x, elbow.y, elbow.z].every(Number.isFinite)) return false;
  direction.copy(shoulder).addScaledVector(axis, reach).sub(elbow);
  if (![direction.x, direction.y, direction.z].every(Number.isFinite) || direction.lengthSq() < 1e-10) return false;
  aimBoneWorld(lower, hand, direction, weight);
  return true;
}

// 前腕をねじり、手のひらを指定した向き（アバター基準）へ近づける
const twistTmp = {
  axis: new THREE.Vector3(),
  cur: new THREE.Vector3(),
  want: new THREE.Vector3(),
  a: new THREE.Vector3(),
  q: new THREE.Quaternion()
};
export function twistToPalm(lower, hand, palmLocal, dir, weight, actor) {
  if (!lower || !hand || !palmLocal || weight <= 0) return;
  lower.getWorldPosition(twistTmp.a);
  hand.getWorldPosition(twistTmp.axis).sub(twistTmp.a);
  if (twistTmp.axis.lengthSq() < 1e-10) return;
  twistTmp.axis.normalize();
  hand.updateWorldMatrix(true, false);
  twistTmp.cur.copy(palmLocal).transformDirection(hand.matrixWorld);
  actor.getWorldQuaternion(aimTmp.body);
  twistTmp.want.set(dir[0], dir[1], dir[2]).applyQuaternion(aimTmp.body);
  // 前腕の軸に垂直な面へ投影し、その面内での角度だけ回す
  twistTmp.cur.addScaledVector(twistTmp.axis, -twistTmp.cur.dot(twistTmp.axis));
  twistTmp.want.addScaledVector(twistTmp.axis, -twistTmp.want.dot(twistTmp.axis));
  if (twistTmp.cur.lengthSq() < 1e-8 || twistTmp.want.lengthSq() < 1e-8) return;
  const angle = Math.atan2(
    twistTmp.a.crossVectors(twistTmp.cur, twistTmp.want).dot(twistTmp.axis),
    twistTmp.cur.dot(twistTmp.want)
  );
  twistTmp.q.setFromAxisAngle(twistTmp.axis, angle * weight);
  rotateBoneWorld(lower, twistTmp.q);
}

// エモートの腕の向きを反映する。remote が偽なら def.aim には null を渡す（自分のアバターとして計算させる）。
// shownHands を渡すと、1人称で表示する手（'left'・'right'）を追加する
export function applyEmoteAim(rig, emote, actor, remote = false, shownHands = null) {
  if (!emote?.def?.aim) return;
  const pose = emote.def.aim(emote.t, remote ? { rig, actor, params: emote.params, prone: emote.prone } : null);
  const w = emote.blend * (pose.weight ?? 1);
  const firstChild = (entry) => entry?.bone.children.find((c) => c.isBone || c.type === 'Object3D' || c.isMesh);
  for (const [side, hand] of [
    ['right', rig.rightHand],
    ['left', rig.leftHand]
  ]) {
    const upper = rig[`${side}UpperArm`];
    const lower = rig[`${side}LowerArm`];
    const wrist = hand || firstChild(lower);
    const target = pose[`${side}Target`];
    const upperDirection = pose[`${side}Upper`];
    const lowerDirection = pose[`${side}Lower`];
    if (
      shownHands &&
      emote.def.showHands &&
      w > 0 &&
      upper &&
      lower &&
      wrist &&
      (target || upperDirection || lowerDirection)
    )
      shownHands.push(side);
    if (target && upper && lower && wrist) {
      reachHand(upper.bone, lower.bone, wrist, target, w, pose[`${side}Bend`]);
    } else {
      if (upperDirection && upper && lower) aimBone(upper.bone, lower.bone, upperDirection, w, actor);
      if (lowerDirection && lower) aimBone(lower.bone, wrist, lowerDirection, w, actor);
    }
    if (pose[`${side}Palm`] && lower) twistToPalm(lower.bone, hand, rig[`${side}Palm`], pose[`${side}Palm`], w, actor);
  }
}

// ---- 手の追跡（Webカメラなど） ----
const HAND_SIDES = ['left', 'right'];
// 手ごとの状態。target* に追跡した位置（画面の 0〜1 と奥行き）を入れると、表示はそこへ滑らかに近づく
export function createTrackedHands() {
  const hand = (x) => ({ weight: 0, targetWeight: 0, x, targetX: x, y: 0.7, targetY: 0.7, z: 0, targetZ: 0 });
  return { left: hand(0.65), right: hand(0.35) };
}
export function setTrackedHands(states, hands) {
  for (const side of HAND_SIDES) {
    const state = states[side];
    const hand = hands?.[side];
    state.targetWeight = hand ? 1 : 0;
    if (!hand) continue;
    state.targetX = THREE.MathUtils.clamp(hand.x, 0, 1);
    state.targetY = THREE.MathUtils.clamp(hand.y, 0, 1);
    state.targetZ = THREE.MathUtils.clamp(hand.z, -0.5, 0.5);
  }
}
// 送るための値（追跡している手だけ、[x, y, z]）
export function trackedHandsMessage(states) {
  return Object.fromEntries(
    HAND_SIDES.filter((side) => states[side].targetWeight > 0).map((side) => {
      const h = states[side];
      return [side, [h.targetX, h.targetY, h.targetZ].map((v) => Math.round(v * 1000) / 1000)];
    })
  );
}
// 受け取った値（trackedHandsMessage の形）を、表示用の状態に入れる
export function updateRemoteHandTargets(states, input) {
  for (const side of HAND_SIDES) {
    const h = input?.[side];
    const state = (states[side] ??= { weight: 0, x: 0.5, y: 0.7, z: 0, targetX: 0.5, targetY: 0.7, targetZ: 0 });
    state.targetWeight = h ? 1 : 0;
    if (h) [state.targetX, state.targetY, state.targetZ] = h;
  }
}
// 体を基準にした位置（m）を、setTrackedHands に渡す値へ直す（applyTrackedHandPose の逆）
export const trackedHandAt = (point, height) => ({
  x: 0.5 - point.x / height,
  y: (1.15 - point.y / height) / 0.85,
  z: (0.15 - point.z / height) / 0.8
});
const trackedHandTargets = { left: new THREE.Vector3(), right: new THREE.Vector3() };
function applyTrackedHandPose(rig, dt, proneAmt, context) {
  const height = Math.max(context.height ?? 1.6, 0.1);
  for (const side of HAND_SIDES) {
    const state = context.hands?.[side];
    if (!state) continue;
    const controller = context.vrHands?.[side];
    state.weight = THREE.MathUtils.damp(state.weight, state.targetWeight, 12, dt);
    // コントローラーの位置は揺れないため、遅れないようにそのまま使う
    const follow = controller ? 1 : 1 - Math.exp(-12 * dt);
    for (const [axis, key] of [['x', 'targetX'], ['y', 'targetY'], ['z', 'targetZ']]) state[axis] += (state[key] - state[axis]) * follow;
    const upper = rig[`${side}UpperArm`];
    const lower = rig[`${side}LowerArm`];
    const hand = rig[`${side}Hand`];
    if (
      state.weight < 0.001 ||
      context.hideTrackedHands ||
      proneAmt > 0.01 ||
      context.emote?.id ||
      !upper ||
      !lower ||
      !hand
    )
      continue;
    const target = trackedHandTargets[side].set(
      (0.5 - state.x) * height,
      (1.15 - state.y * 0.85) * height,
      (0.15 - state.z * 0.8) * height
    );
    context.actor.localToWorld(target);
    reachHand(upper.bone, lower.bone, hand, target, state.weight, null);
    if (!controller) continue;
    twistToPalm(lower.bone, hand, rig[`${side}Palm`], controller.palm, state.weight, context.actor);
    const finger = rig[`${side}Fingers`]?.find((entry) => entry.finger === 'middle')?.bone;
    if (finger) aimBone(hand, finger, controller.direction, state.weight, context.actor);
    context.shownHands?.push(side);
  }
}

// 指の骨を曲げる。value は [付け根の曲げ, 先の曲げ, 開き]（度）、closed は value がないときの曲げ（度）
// ペンを持つときの、関節ごとの指の曲げ（度）
const PEN_FINGERS = { thumb: 28, index: 38, middle: 48 };
function setFinger(entry, closed, value, weight) {
  const bend = value ? THREE.MathUtils.lerp(closed, value[entry.segment === 0 ? 0 : 1], weight) : closed;
  setJoint(entry, bend * DEG);
  if (!value || entry.segment !== 0) return;
  tmpSwingQuat.setFromAxisAngle(entry.spread, value[2] * DEG * weight);
  entry.bone.quaternion.premultiply(tmpSwingQuat);
}

// 伏せたときの腕。肘を床に着け、前腕を前へ伸ばして床に置く。rise は上体が水平から起きている角度
const ELBOW_THICKNESS = 0.08; // 袖を含めた、床から肘までの高さ（股関節の高さに対する割合）
const armPoint = { shoulder: new THREE.Vector3(), elbow: new THREE.Vector3() };
function layArms(rig, root, floorY, hipY, rise, weight, crawlSwing, standing) {
  root.updateWorldMatrix(true, false);
  for (const side of HAND_SIDES) {
    const [upper, lower] = [rig[`${side}UpperArm`], rig[`${side}LowerArm`]];
    if (!upper?.bone || !lower?.bone) continue;
    upper.bone.updateWorldMatrix(true, false);
    lower.bone.updateWorldMatrix(true, false);
    const shoulder = armPoint.shoulder.setFromMatrixPosition(upper.bone.matrixWorld);
    const length = shoulder.distanceTo(armPoint.elbow.setFromMatrixPosition(lower.bone.matrixWorld));
    const drop = length > 1e-4 ? (shoulder.y - floorY - ELBOW_THICKNESS * hipY) / length : 0;
    const slope = Math.asin(THREE.MathUtils.clamp(drop, 0, 1));
    const swing = 15 * DEG * crawlSwing * (side === 'left' ? 1 : -1);
    setJoint(upper, THREE.MathUtils.lerp(-standing[`${side}Upper`], -(Math.PI - slope - rise) + swing, weight));
    setJoint(lower, THREE.MathUtils.lerp(-standing[`${side}Lower`], -slope - swing, weight));
  }
}

// ---- 体全体の姿勢 ----
// 座っている間、手のひらを太ももの上に置く。腕や脚の長さ、座面の高さが違っても手が浮かないよう、太ももの位置から求める
const LAP = { along: 0.55, lift: 0.4, spread: 0.12 }; // 太ももの長さに対する、股関節からの距離・太ももの上面と手の厚み・外側への開き
const lap = { hip: new THREE.Vector3(), knee: new THREE.Vector3(), up: new THREE.Vector3(), out: new THREE.Vector3(),
  target: new THREE.Vector3(), bend: new THREE.Vector3(), body: new THREE.Quaternion() };
function restHands(rig, actor, hipY, weight) {
  if (weight <= 0) return;
  actor.getWorldQuaternion(lap.body);
  for (const side of HAND_SIDES) {
    const [upperLeg, lowerLeg, upper, lower] = ['UpperLeg', 'LowerLeg', 'UpperArm', 'LowerArm'].map((part) => rig[side + part]?.bone);
    const hand = rig[`${side}Hand`];
    if (!upperLeg || !lowerLeg || !upper || !lower || !hand) continue;
    upperLeg.getWorldPosition(lap.hip);
    const thigh = lap.knee.copy(lowerLeg.getWorldPosition(lap.target)).sub(lap.hip); // 股関節から膝への向き
    const length = thigh.length();
    if (!(length > hipY * 0.1)) continue;
    lap.out.set(side === 'left' ? 1 : -1, 0, 0).applyQuaternion(lap.body);
    // 太ももに垂直な、上または手前の向き
    lap.up.crossVectors(thigh, lap.out).multiplyScalar(side === 'left' ? 1 : -1).normalize();
    if (lap.up.y < 0) lap.up.negate();
    lap.target.copy(lap.hip).addScaledVector(thigh, LAP.along).addScaledVector(lap.up, length * LAP.lift).addScaledVector(lap.out, length * LAP.spread);
    // 肘は外側と後ろへ向ける
    lap.bend.set(0, -0.3, -1).applyQuaternion(lap.body).addScaledVector(lap.out, 0.6);
    if (!reachHand(upper, lower, hand, lap.target, weight, lap.bend)) continue;
    const palm = lap.up.clone().negate().applyQuaternion(lap.body.clone().invert());
    twistToPalm(lower, hand, rig[`${side}Palm`], palm.toArray(), weight, actor);
    const finger = rig[`${side}Fingers`]?.find(({ finger: name }) => name === 'middle')?.bone;
    if (finger) aimBoneWorld(hand, finger, thigh, weight);
  }
}

// 三角座りでは、両手をすねの前に回して抱える。位置は膝と足首から求める
const HUG = { along: 0.45, front: 0.17, apart: 0.04, step: 0.04 }; // すねの上の位置（膝からの割合）と、股関節の高さに対する手首の位置
function hugKnees(rig, actor, hipY, weight) {
  if (weight <= 0) return;
  actor.getWorldQuaternion(lap.body);
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(lap.body);
  const center = new THREE.Vector3();
  const legs = HAND_SIDES.map((side) => {
    const knee = rig[`${side}LowerLeg`]?.bone;
    const foot = knee && childJoint(knee);
    if (!knee) return null;
    const point = knee.getWorldPosition(new THREE.Vector3());
    // 足の骨がないモデルは、すねが前下がりに伸びているとみなす
    if (foot) foot.getWorldPosition(lap.target);
    else lap.target.copy(point).addScaledVector(forward, hipY * 0.15).setY(point.y - hipY * 0.4);
    return point.lerp(lap.target, HUG.along);
  });
  if (legs.some((point) => !point)) return;
  center.addVectors(...legs).multiplyScalar(0.5).addScaledVector(forward, hipY * HUG.front);
  for (const side of HAND_SIDES) {
    const [upper, lower] = ['UpperArm', 'LowerArm'].map((part) => rig[side + part]?.bone);
    const hand = rig[`${side}Hand`];
    if (!upper || !lower || !hand) continue;
    const sign = side === 'left' ? 1 : -1;
    lap.out.set(sign, 0, 0).applyQuaternion(lap.body);
    lap.target.copy(center).addScaledVector(lap.out, hipY * HUG.apart);
    lap.target.y += sign * hipY * HUG.step / 2; // 左右の手が重ならないようにずらす
    lap.bend.set(0, -0.6, -0.2).applyQuaternion(lap.body).addScaledVector(lap.out, 1.6);
    if (!reachHand(upper, lower, hand, lap.target, weight, lap.bend)) continue;
    const palm = forward.clone().negate().applyQuaternion(lap.body.clone().invert());
    twistToPalm(lower, hand, rig[`${side}Palm`], palm.toArray(), weight, actor);
    const finger = rig[`${side}Fingers`]?.find(({ finger: name }) => name === 'middle')?.bone;
    if (finger) aimBoneWorld(hand, finger, lap.out.clone().negate(), weight);
  }
}

// phase: 歩行の位相（ラジアン）。walkAmt・runAmt・sprintAmt・sitAmt: 各姿勢の混ぜ具合（0〜1）。
// context は次の値を持つ。
//   root: アバターの表示（上下動と傾きを入れる）/ actor: 体の向きを持つ親 / rig: ボーン
//   emote: エモートの状態 / crouch・deep・prone・tuck: しゃがむ・深くしゃがむ・伏せる・ジャンプの膝の引き寄せ（0〜1）
//   floor: 床に座っているか / hipY: 股関節の高さ / height: 身長 / hands: 手の追跡の状態
//   local: 自分のアバターか / firstPerson: 1人称で見ているか（持った物の構えを変える） / firstPersonSwing: 1人称で腕を振っているか（腕の向きは別に計算する）
//   carryPose: 物を持つ姿勢（{ bend, weight, gripWidth, gripHeight, radius, x, y, z }）/ debugGrip: 指の確認用
//   shownHands: 1人称で表示する手を入れる配列 / hideTrackedHands: 手の追跡を反映しない
//   vrHands: コントローラーで動かす手（{ left, right }。各 { direction: 指の向き, palm: 手のひらの向き }、体を基準）。持ち物もその手で持つ
export function applyBodyPose(phase, walkAmt, runAmt, sprintAmt, sitAmt, dt, context) {
  const { root, actor, emote = null, crouch = 0, deep = 0, prone = 0, tuck = 0, rig, carryPose = null } = context;
  if (!rig) return;
  resetExtremities(rig);
  const u = (((phase / (Math.PI * 2)) % 1) + 1) % 1;
  // gaitModifier はプラグインが player:pose-context 等で足す歩行の調整。
  // { leg(u) -> { hip, knee }（度）, arm（腕振りの追加・度）, lean（前傾の追加・ラジアン） }
  const gaitMod = walkAmt > 0 && sitAmt < 1 ? context.gaitModifier : null;
  const gaitWeight = walkAmt * (1 - sitAmt);
  const legExtra = (phaseU) => {
    const extra = gaitMod?.leg?.(phaseU);
    return extra ? { hip: (Number(extra.hip) || 0) * gaitWeight, knee: (Number(extra.knee) || 0) * gaitWeight } : null;
  };
  const l = legAngles(u, runAmt, sprintAmt, legExtra(u));
  const r = legAngles((u + 0.5) % 1, runAmt, sprintAmt, legExtra((u + 0.5) % 1));
  // 腕は反対側の脚と同じ向きに振る（左脚が後ろへ蹴り出すときに左腕が前）
  // 小走りでは歩くときに近い腕の振り方にし、全力に近づくほど大きく振る
  const armAmp = THREE.MathUtils.lerp(14 + (Number(gaitMod?.arm) || 0) * gaitWeight, THREE.MathUtils.lerp(14, 42, sprintAmt), runAmt) * DEG;
  const armL = armAmp * Math.cos(Math.PI * 2 * (u - 0.45));
  const armR = -armL;
  const elbow = THREE.MathUtils.lerp(12, THREE.MathUtils.lerp(30, 90, sprintAmt), runAmt) * DEG;
  // ジャンプ中は腕を少し前へ上げて釣り合いを取る
  const jumpArm = 35 * DEG * tuck;
  const rest = 6 * DEG * (1 - walkAmt) * (1 - sitAmt);

  const mix = (walk, sit) => THREE.MathUtils.lerp(walk * walkAmt, sit, sitAmt);
  const sitHeight = context.floor ? FLOOR_SIT_HEIGHT : context.sitHeight;
  const chair = !context.floor && sitAmt > 0 && sitHeight > 0 && root ? chairFit(rig, context.hipY ?? 0.8, sitHeight) : null;
  const share = legShare(rig, context.hipY ?? 0.8);
  const sit = { ...SIT_POSE[context.floor ? 'floor' : 'chair'],
    ...(context.floor ? floorLegs(share) : chairLegs(sitHeight, share, chair?.offset)) };
  // エモートでしゃがむときは、股関節と膝を曲げて腰を落とす
  const body = emoteBody(emote);
  // Cosmetic posture only; do not move the collision body or override an interaction.
  const tremor = emote?.id ? 0 : THREE.MathUtils.clamp(context.tremor || 0, 0, 1) * (1 - prone) * (1 - walkAmt * 0.75);
  const tremorTime = performance.now() * 0.001;
  const shiver = Math.sin(tremorTime * 37) * 0.7 + Math.sin(tremorTime * 23) * 0.3;
  body.lean += (2 + shiver * 1.5) * DEG * tremor;
  if (carryPose) {
    body.crouch = Math.max(body.crouch, carryPose.bend);
    body.lean += carryPose.bend * 32 * DEG;
  }
  // しゃがむときは腰を落として上体を少し前へ傾ける
  // 座っている間は脚を座った姿勢に保ち、エモートのしゃがむ量は上体の前傾だけにする
  body.lean += body.crouch * 25 * DEG * sitAmt;
  body.crouch *= 1 - sitAmt;
  body.crouch = Math.max(body.crouch, Math.max(0.45 * crouch, 0.9 * deep) * (1 - sitAmt));
  body.lean += (18 + 12 * deep) * DEG * crouch * (1 - sitAmt);
  // 蹴るときは上体を少し後ろへ反らす
  const kick = kickPose(context.ballKick);
  const kickAmt = emote?.id ? 0 : kick.weight * (1 - sitAmt) * (1 - THREE.MathUtils.smoothstep(prone, 0, 1));
  body.lean -= 8 * DEG * kickAmt;
  const crouchHip = 70 * DEG * body.crouch;
  const crouchKnee = 120 * DEG * body.crouch;
  // ジャンプ中は膝を胸へ引き寄せる（腰は下げない）
  const tuckHip = 55 * DEG * tuck;
  const tuckKnee = 80 * DEG * tuck;
  const proneAmt = THREE.MathUtils.smoothstep(prone, 0, 1);
  // Optional scripted resting pose, e.g. lying on bedding. The actor's
  // collision origin is unchanged; the visual body pivots around its hips.
  const recline = THREE.MathUtils.smoothstep(context.recline || 0, 0, 1);
  const restMix = (normal, degrees) => THREE.MathUtils.lerp(normal, degrees * DEG, recline);
  const crawlSwing = Math.sin(phase) * walkAmt;
  const proneMix = (normal, degrees, resting = 0) => restMix(THREE.MathUtils.lerp(normal, degrees * DEG, proneAmt), resting);
  setJoint(rig.leftUpperLeg, proneMix(-(mix(l.hip, sit.hip) + crouchHip + tuckHip), 4 * crawlSwing));
  setJoint(rig.rightUpperLeg, proneMix(-THREE.MathUtils.lerp(mix(r.hip, sit.hip) + crouchHip + tuckHip * 0.8, crouchHip + kick.hip, kickAmt), -4 * crawlSwing));
  setJoint(
    rig.leftLowerLeg,
    proneMix(mix(l.knee, sit.knee) + crouchKnee + tuckKnee, 4 + 13 * Math.max(0, crawlSwing))
  );
  setJoint(
    rig.rightLowerLeg,
    proneMix(THREE.MathUtils.lerp(mix(r.knee, sit.knee) + crouchKnee + tuckKnee, crouchKnee + kick.knee, kickAmt), 4 + 13 * Math.max(0, -crawlSwing))
  );
  // 足の裏を床に合わせる（座る・しゃがむ）か、伏せたときに足首を伸ばす
  const footPitch = THREE.MathUtils.lerp(sit.foot * sitAmt + (crouchHip - crouchKnee) * (1 - sitAmt), 65 * DEG, proneAmt) * (1 - recline);
  if (footPitch && root)
    for (const side of HAND_SIDES) pitchFoot(rig, root, side, footPitch);
  if (chair && sitAmt === 1) refineChairFit(chair, rig, root);
  // 肘は歩行中も軽く曲げ、座ると手を膝に置く程度に曲げる
  const arms = {
    // 蹴る脚と反対側の腕を前へ出して釣り合いを取る
    leftUpper: mix(armL, sit.upperArm) + jumpArm + kick.hip * 0.6 * kickAmt,
    rightUpper: mix(armR, sit.upperArm) + jumpArm - kick.hip * 0.4 * kickAmt,
    leftLower: mix(elbow + Math.max(0, armL) * 0.5, sit.lowerArm) + rest + (4 + shiver * 1.2) * DEG * tremor,
    rightLower: mix(elbow + Math.max(0, armR) * 0.5, sit.lowerArm) + rest + (4 - shiver * 1.2) * DEG * tremor
  };
  setJoint(rig.leftUpperArm, proneMix(-arms.leftUpper, -108 + 15 * crawlSwing));
  setJoint(rig.rightUpperArm, proneMix(-arms.rightUpper, -108 - 15 * crawlSwing));
  setJoint(rig.leftLowerArm, proneMix(-arms.leftLower, -45 - 10 * crawlSwing));
  setJoint(rig.rightLowerArm, proneMix(-arms.rightLower, -45 + 10 * crawlSwing));
  // 指を曲げて握る（親指は浅く曲げる）。指さしでは人差し指だけ伸ばす
  const hold = !emote?.id && prone < 0.1 ? THREE.MathUtils.clamp(Number(context.heldRight) || 0, 0, 1) : 0;
  const draw = hold * hold * (3 - 2 * hold);
  const grip = Math.max(emoteGrip(emote), carryPose?.weight || 0, (context.manualArm ? 0 : 0.85 * draw), context.debugGrip ? 1 : 0);
  const pointing = emote?.def?.hand === 'point';
  const fingers = emote?.def?.fingers?.(emote.t);
  // ペンは、親指・人差し指・中指でつまみ、残りの指を軽く握る
  const pinch = hold * THREE.MathUtils.clamp(Number(context.penGrip) || 0, 0, 1);
  for (const side of HAND_SIDES)
    for (const f of rig[`${side}Fingers`] ?? []) {
      const fist = side === 'left' || (pointing && f.finger === 'index') ? 0 : grip * (f.finger === 'thumb' ? 35 : 75);
      const closed = side === 'left' ? fist : THREE.MathUtils.lerp(fist, PEN_FINGERS[f.finger] ?? 60, pinch);
      setFinger(f, closed, fingers?.[`${side}${f.finger[0].toUpperCase()}${f.finger.slice(1)}`], emote?.blend ?? 0);
    }

  if (!root) return;
  // 上下動: 歩行は両脚支持期（u=0, 0.5）で低く、走行は立脚期の中ごろ（u≈0.17）で低く、両足が浮く間に高い
  const low = THREE.MathUtils.lerp(0, 0.17, runAmt);
  const amp = THREE.MathUtils.lerp(0.015, THREE.MathUtils.lerp(0.035, 0.05, sprintAmt), runAmt);
  const dip = (1 + Math.cos(Math.PI * 4 * (u - low))) / 2;
  // しゃがむ量に応じて、脚が縮んだ分だけ体を下げる
  const hipY = context.hipY ?? 0.8;
  const { thigh, ankle } = legShare(rig, hipY);
  let legDrop = hipY * (thigh * (1 - Math.cos(crouchHip)) + (1 - thigh - ankle) * (1 - Math.cos(crouchHip - crouchKnee)));
  // その場でしゃがむときは、実際の足の高さに合わせる
  const grounded = (1 - walkAmt) * (1 - sitAmt) * (1 - proneAmt) * (1 - Math.min(1, tuck));
  if (body.crouch > 0 && grounded > 0) legDrop = THREE.MathUtils.lerp(legDrop, footLift(rig, root) ?? legDrop, grounded);
  const standingY = -amp * walkAmt * (1 - sitAmt) * dip - legDrop;
  // 走るときは上体を前へ傾ける（小走り約5°、全力約20°）。
  // 背骨と胸のボーンに分けて背中を丸め、体全体は少しだけ傾ける。ボーンがなければ体全体を傾ける
  const runLean = THREE.MathUtils.lerp(5, 20, sprintAmt) * DEG * runAmt * walkAmt * (1 - sitAmt);
  const gaitLean = (Number(gaitMod?.lean) || 0) * gaitWeight;
  // 床に座ったときは、膝を抱えるように上体を前へ傾ける
  const lean = (runLean + gaitLean + (sit.lean || 0) * sitAmt + body.lean) * (1 - proneAmt) * (1 - recline);
  const spineShare = rig.chest ? 0.45 : 0.8;
  // 背骨は脚と回転の向きが逆で、正の回転で前へ曲がる
  const arch = rig.spine ? PRONE_ARCH * proneAmt * (1 - recline) : 0;
  if (rig.spine) setJoint(rig.spine, lean * spineShare - arch * (rig.chest ? 0.6 : 1));
  if (rig.chest) setJoint(rig.chest, lean * 0.35 - arch * 0.4);
  if (rig.torsoPivot) rig.torsoPivot.rotation.set(lean, 0, 0);
  const standingTilt = rig.spine ? (runLean + gaitLean) * 0.2 : (runLean + gaitLean) * 0.8;
  const tilt = proneMix(standingTilt, PRONE_TILT / DEG, -88);
  root.rotation.x = tilt;
  // 腰を支点にして体を倒し、頭と足を前後に伸ばす
  // 床に座る間は actor を床より下げるため、その分を戻して床の高さを求める
  const floorOffset = context.floor ? (1 - FLOOR_SIT_HEIGHT) * hipY * sitAmt : 0;
  context.floorY = actor.position.y + floorOffset;
  const lying = proneAmt > 0 ? lyingHeight(rig, root, PRONE_TILT, hipY) : null;
  const proneHipY = floorOffset + (lying === null ? 0.18 : lying + hipY * Math.cos(PRONE_TILT));
  const restingHipY = (context.restHeight ?? .18) - actor.position.y;
  const groundHipY = THREE.MathUtils.lerp(hipY * Math.cos(standingTilt) + standingY, proneHipY, proneAmt);
  root.position.y = THREE.MathUtils.lerp(groundHipY, restingHipY, recline) - hipY * Math.cos(tilt);
  root.position.x = 0;
  root.position.z = hipY * (Math.sin(standingTilt) * (1 - proneAmt) * (1 - recline) - Math.sin(tilt));
  if (proneAmt > 0 && !recline) layArms(rig, root, context.floorY, hipY, Math.PI / 2 - PRONE_TILT + arch, proneAmt, crawlSwing, arms);
  if (sitAmt > 0 && !proneAmt && !recline)
    (context.floor ? hugKnees : restHands)(rig, actor, hipY, sitAmt * (1 - (emote?.id ? emote.blend ?? 1 : 0)));
  // 関節ごとの回転で指定したエモート。歩いているときと座っているときは、脚を動かさない
  if (!proneAmt && !recline) applyJointPose(rig, root, emote, hipY, (1 - walkAmt) * (1 - sitAmt));
  // エモートの腕は、上体の傾きなどを反映したあとの姿勢から向きを合わせる
  if ((!proneAmt || emote?.def?.allowProne) && !recline && !context.firstPersonSwing)
    applyEmoteAim(rig, emote, actor, !context.local, context.shownHands);
  if (carryPose) {
    const heading = actor.rotation.y;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    for (const side of ['left', 'right']) {
      const upper = rig[`${side}UpperArm`];
      const lower = rig[`${side}LowerArm`];
      const hand = rig[`${side}Hand`];
      if (!upper || !lower || !hand) continue;
      const width = (side === 'left' ? 1 : -1) * carryPose.gripWidth;
      const near = carryPose.radius * 0.45;
      const target = new THREE.Vector3(
        carryPose.x + cos * width - sin * near,
        carryPose.y + carryPose.gripHeight,
        carryPose.z - sin * width - cos * near
      );
      reachHand(upper.bone, lower.bone, hand, target, carryPose.weight);
      if (carryPose.weight > 0) context.shownHands?.push(side);
    }
  } else applyTrackedHandPose(rig, dt, proneAmt, context);
  const throwPhase = THREE.MathUtils.clamp(Number(context.ballThrow) || 0, 0, 1);
  if ((hold || throwPhase) && !context.vrHands?.right && rig.rightUpperArm && rig.rightLowerArm && rig.rightHand) {
    const height = context.height ?? 1.6;
    const aim = clampHeldAim(context.heldAim);
    // 参加者の向きは間隔を空けて届くため、滑らかに近づける
    if (!context.local && rig.heldAim)
      for (let i = 0; i < 3; i++) aim[i] = THREE.MathUtils.damp(rig.heldAim[i], aim[i], 14, dt);
    rig.heldAim = aim;
    const swing = throwPhase ? (throwPhase < .4 ? -Math.sin(throwPhase / .4 * Math.PI / 2) * .24 : THREE.MathUtils.lerp(-.24, .44, Math.min(1, (throwPhase - .4) / .25)) * (1 - Math.max(0, (throwPhase - .65) / .35))) : 0;
    const raise = throwPhase ? .23 * Math.sin(Math.PI * throwPhase) : 0;
    const target = heldTarget(actor, height, aim, context.manualArm ? 1 : pinch, new THREE.Vector3(), {
      draw,
      push: swing,
      firstPerson: context.firstPerson && !context.manualArm ? 1 - pinch : 0,
      lower: height * (0.16 * crouch + 0.12 * deep + 0.19 * sitAmt - raise)
    });
    reachHand(rig.rightUpperArm.bone, rig.rightLowerArm.bone, rig.rightHand, target, Math.min(pinch > 0 || context.manualArm ? 1 : 0.95, Math.max(hold * 3, throwPhase ? Math.min(1, (1 - throwPhase) * 8) : 0)), new THREE.Vector3(0, -1, 0));
    // 物の傾きに合わせて前腕をねじる
    if (aim[2]) {
      const axis = rig.rightHand.getWorldPosition(new THREE.Vector3()).sub(rig.rightLowerArm.bone.getWorldPosition(new THREE.Vector3()));
      if (axis.lengthSq() > 1e-10) rotateBoneWorld(rig.rightLowerArm.bone, new THREE.Quaternion().setFromAxisAngle(axis.normalize(), aim[2] * draw));
    }
    context.shownHands?.push('right');
  }
}

// ---- 首の向き ----
export const HEAD_YAW_MAX = 70 * DEG;
export const HEAD_PITCH_UP = 35 * DEG;
export const HEAD_PITCH_DOWN = 45 * DEG;
const EYE_ABOVE_HEAD = 0.08; // 頭のボーン（首の付け根の近く）から目までの高さ（m）
const LOOK_MIN_DISTANCE = 0.8; // 上下の角度を求めるときの、相手までの最短の距離（m）
const headTmp = {
  dir: new THREE.Vector3(),
  body: new THREE.Quaternion(),
  inverse: new THREE.Quaternion(),
  q: new THREE.Quaternion(),
  yaw: new THREE.Quaternion(),
  axis: new THREE.Vector3(),
  head: new THREE.Vector3()
};
// 首の可動域に収めた向き
export const clampHeadLook = (yaw, pitch) => ({
  yaw: THREE.MathUtils.clamp(yaw, -HEAD_YAW_MAX, HEAD_YAW_MAX),
  pitch: THREE.MathUtils.clamp(pitch, -HEAD_PITCH_UP, HEAD_PITCH_DOWN)
});
// target（世界座標）の方を見る首の向き。間近では高さのわずかな差でも急な角度になるため、上下は一定の距離があるものとして求める。
// 真後ろにあるときは正面に戻す（左右に振り切れて反対側へ跳ばないように）
export function headLookToward(rig, actor, target) {
  if (!rig?.head || !target) return { yaw: 0, pitch: 0 };
  actor.getWorldQuaternion(headTmp.body);
  rig.head.bone.getWorldPosition(headTmp.head);
  headTmp.head.y += EYE_ABOVE_HEAD;
  headTmp.dir.copy(target).sub(headTmp.head).applyQuaternion(headTmp.inverse.copy(headTmp.body).invert());
  const yaw = Math.atan2(headTmp.dir.x, headTmp.dir.z);
  const pitch = -Math.atan2(headTmp.dir.y, Math.max(LOOK_MIN_DISTANCE, Math.hypot(headTmp.dir.x, headTmp.dir.z)));
  return clampHeadLook(Math.abs(yaw) > 150 * DEG ? 0 : yaw, pitch);
}
// 首と頭のボーンに向きを分けて回す。伏せているときは頭を起こす
export function applyAvatarHeadLook(rig, actor, root, yaw, pitch, prone = 0) {
  if (!rig?.head) return;
  const parts = [rig.neck, rig.head].filter(Boolean);
  for (const p of parts) p.bone.quaternion.copy(p.baseQuat);
  actor.getWorldQuaternion(headTmp.body);
  if (prone > 0) {
    const proneAmt = THREE.MathUtils.smoothstep(prone, 0, 1);
    const correction = (8 * DEG - (root?.rotation.x ?? 0) + (rig.spine ? PRONE_ARCH : 0)) * proneAmt;
    headTmp.axis.set(1, 0, 0).applyQuaternion(headTmp.body);
    for (const part of parts) {
      const share = parts.length === 1 ? 1 : part === rig.neck ? 0.45 : 0.55;
      headTmp.q.setFromAxisAngle(headTmp.axis, correction * share);
      rotateBoneWorld(part.bone, headTmp.q);
    }
  }
  for (const p of parts) {
    const share = parts.length === 1 ? 1 : p === rig.neck ? 0.4 : 0.6;
    headTmp.axis.set(0, 1, 0).applyQuaternion(headTmp.body);
    headTmp.yaw.setFromAxisAngle(headTmp.axis, yaw * share);
    headTmp.axis.set(1, 0, 0).applyQuaternion(headTmp.body);
    // 左右に回してから上下に回す。1つの回転にまとめ、行列の計算を1回で済ませる
    headTmp.q.setFromAxisAngle(headTmp.axis, pitch * share).multiply(headTmp.yaw);
    rotateBoneWorld(p.bone, headTmp.q);
  }
}
// state（{ yaw, pitch }）を target へ滑らかに近づけて反映する
export function updateAvatarHeadLook(state, target, dt, context) {
  state.yaw = THREE.MathUtils.damp(state.yaw, target.yaw, 8, dt);
  state.pitch = THREE.MathUtils.damp(state.pitch, target.pitch, 8, dt);
  const rest = 1 - (context.recline || 0);
  applyAvatarHeadLook(context.rig, context.actor, context.root, state.yaw * rest, state.pitch * rest, context.prone);
  if (!context.prone && context.rig) applyHeadPose(context.rig, context.root, context.emote);
}

// ---- 伏せたときの接地 ----
const floorSampleCache = new WeakMap();
const floorSample = new THREE.Vector3();
// メッシュが参照するボーン。VRM の rig は、向きをそろえた別のボーン（Normalized_ と元の名前）を指す
export function skinBone(joint, root) {
  const bone = joint?.bone;
  if (!bone?.name.startsWith('Normalized_')) return bone;
  return root.getObjectByName(bone.name.slice('Normalized_'.length)) ?? bone;
}
// 頭と髪・腕・スカートは体を支えないため、体の高さの判断に使わない
function looseBones(rig, root) {
  const loose = new Set();
  for (const joint of [rig?.leftUpperArm, rig?.rightUpperArm, rig?.head]) skinBone(joint, root)?.traverse((node) => loose.add(node));
  for (const bone of skirtBones(rig, root)) loose.add(bone);
  return loose;
}
// 腰の子のうち、背骨と脚ではないもの（スカートなど）
function skirtBones(rig, root) {
  const bones = new Set();
  const body = [rig?.spine, rig?.leftUpperLeg, rig?.rightUpperLeg].map((joint) => skinBone(joint, root));
  const hips = body[1]?.parent;
  if (!hips || body[0]?.parent !== hips) return bones;
  for (const child of hips.children)
    if (!child.isMesh && !body.includes(child)) child.traverse((node) => bones.add(node));
  return bones;
}
function isLoose(mesh, vertex, loose) {
  if (!mesh.isSkinnedMesh) return loose.has(mesh);
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  let best = 0;
  for (let i = 1; i < 4; i++) if (skinWeight.getComponent(vertex, i) > skinWeight.getComponent(vertex, best)) best = i;
  return loose.has(mesh.skeleton.bones[skinIndex.getComponent(vertex, best)]);
}
function getFloorSamples(root, rig) {
  const cached = floorSampleCache.get(root);
  if (cached) return cached;
  const meshes = [];
  const loose = looseBones(rig, root);
  root.traverse((mesh) => {
    if (mesh.isMesh && mesh.geometry.attributes.position?.count && !mesh.userData.isBrowOverlay) meshes.push(mesh);
  });
  // 頂点を毎フレーム全走査せず、各メッシュの描画対象から代表点を選ぶ
  const samplesPerMesh = Math.max(16, Math.floor(1200 / Math.max(1, meshes.length)));
  const samples = meshes.map((mesh) => {
    const { index, groups, attributes } = mesh.geometry;
    const ranges = Array.isArray(mesh.material)
      ? groups.filter(({ materialIndex }) => {
          const material = mesh.material[materialIndex];
          return material?.visible && material.opacity > 0;
        })
      : [{ start: 0, count: index?.count ?? attributes.position.count }];
    const vertices = new Set();
    const count = Math.max(4, Math.floor(samplesPerMesh / Math.max(1, ranges.length)));
    for (const range of ranges) {
      const size = Math.min(count, range.count);
      for (let i = 0; i < size; i++) {
        const offset = Math.floor((i * (range.count - 1)) / Math.max(1, size - 1));
        const vertex = range.start + offset;
        const point = index ? index.getX(vertex) : vertex;
        if (!isLoose(mesh, point, loose)) vertices.add(point);
      }
    }
    return { mesh, vertices };
  });
  floorSampleCache.set(root, samples);
  return samples;
}
// いちばん低い点の高さ。低い点は続けて同じ辺りにあるため、すべての代表点は数フレームに1回だけ調べ、
// その間は前に調べたときの低い点だけを測り直す
const FLOOR_SCAN_INTERVAL = 6;
const FLOOR_CANDIDATES = 48;
const floorScans = new WeakMap(); // root → { wait, candidates: [{ mesh, vertex, y }] }
const floorPointY = (mesh, vertex) => mesh.getVertexPosition(vertex, floorSample).applyMatrix4(mesh.matrixWorld).y;
export function isShown(mesh, root) {
  for (let node = mesh; node && node !== root; node = node.parent) if (!node.visible) return false;
  return Array.isArray(mesh.material) || (mesh.material.visible && mesh.material.opacity !== 0);
}
function lowestPoint(root, rig) {
  const scan = floorScans.get(root);
  if (scan && scan.wait > 0) {
    scan.wait--;
    let lowest = Infinity;
    for (const { mesh, vertex } of scan.candidates) {
      const y = floorPointY(mesh, vertex);
      if (y < lowest) lowest = y;
    }
    return lowest;
  }
  const points = [];
  for (const { mesh, vertices } of getFloorSamples(root, rig)) {
    if (!isShown(mesh, root)) continue;
    for (const vertex of vertices) {
      const y = floorPointY(mesh, vertex);
      if (Number.isFinite(y)) points.push({ mesh, vertex, y });
    }
  }
  points.sort((a, b) => a.y - b.y);
  floorScans.set(root, { wait: FLOOR_SCAN_INTERVAL - 1, candidates: points.slice(0, FLOOR_CANDIDATES) });
  return points[0]?.y ?? Infinity;
}
// 股関節の高さ。ボーンから測れないときは身長の半分とする
export const rigHipY = (rig, height) => rig?.hipY || height * 0.5;
// 伏せているアバターが床に沈まないよう、いちばん低い点が床の上に来るまで root を持ち上げる。持ち上げた量を返す
// 服の裾などの柔らかい部分は、CLOTH_SINK まで床に沈んでもよい（裾の厚みで全身が浮かないようにする）
const CLOTH_SINK = 0.035;
export function keepAboveFloor(root, actor, rig, floorY = actor.position.y) {
  // スキンと VRM のボーンが今の姿勢を反映したあとで、床に近い点を測る
  actor.updateMatrixWorld(true);
  const lowestY = lowestPoint(root, rig);
  const soft = getFloorSamples(root, rig).some(({ mesh }) => mesh.isSkinnedMesh);
  const lift = Number.isFinite(lowestY) ? Math.max(0, floorY + (soft ? -CLOTH_SINK : 0.012) - lowestY) : 0;
  root.position.y += lift;
  return lift;
}
