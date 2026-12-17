// 関節の値と可動域。編集中のコマは { 名前: [a, b, c] } とする。
//   体の関節（avatar/joint-pose.js の JOINT_NAMES）: 回転軸 × 角度（度）
//   指（FINGER_NAMES）: [付け根の曲げ, 先の曲げ, 開き]（度。曲げは手のひら側、開きは中指から離れる向きを正とする）
//   hips: 体のずれ [左, 上, 前]（立っているときの股関節の高さに対する割合、%）。高さは、床に着く位置からのずれとする
//
// 体の関節のスライダーは [前後, 左右, ひねり]。骨の向きを変える回転と、骨を軸にしたひねりに分ける。
// 前後は前へ曲げる向き（ひざは後ろへ曲げる向き）、左右は体の外側を正とし、左右の手足は同じ値で対称になる
import * as THREE from 'three';
import { JOINT_NAMES } from '../../avatar/joint-pose.js';

const SIDES = ['left', 'right'];
export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
export const FINGER_NAMES = SIDES.flatMap((side) => FINGERS.map((finger) => side + finger));
export const isFinger = (name) => FINGER_NAMES.includes(name);
const isRotation = (name) => JOINT_NAMES.includes(name);
export const isTrunk = (name) => !/^(left|right)/.test(name);
export const sideOf = (name) => SIDES.find((side) => name.startsWith(side)) ?? null;

const DEG = Math.PI / 180;
const clamp = (v, [min, max]) => Math.max(min, Math.min(max, v));
const round = (v) => Math.round(v * 10) / 10 || 0;

// ---- 回転の表し方の変換 ----
const axis = new THREE.Vector3();
export function toQuaternion([x, y, z], target = new THREE.Quaternion()) {
  const angle = axis.set(x, y, z).length();
  return angle < 1e-6 ? target.identity() : target.setFromAxisAngle(axis.divideScalar(angle), angle * DEG);
}
function rotationVector(q) {
  const sign = q.w < 0 ? -1 : 1;
  const sin = Math.hypot(q.x, q.y, q.z);
  if (sin < 1e-6) return [0, 0, 0];
  const scale = (sign * 2 * Math.atan2(sin, Math.abs(q.w))) / DEG / sin;
  return [q.x * scale, q.y * scale, q.z * scale];
}
export const fromQuaternion = (q) => rotationVector(q).map(round);

function angleSigns(name) {
  const side = name.startsWith('right') ? -1 : 1;
  return [isTrunk(name) || name.endsWith('LowerLeg') ? 1 : -1, side, side];
}
export function anglesOf(name, rotation) {
  const [x, z, y] = angleSigns(name);
  const twist = new THREE.Quaternion(0, rotation.y, 0, rotation.w);
  if (twist.lengthSq() < 1e-8) twist.identity();
  else twist.normalize();
  const [, angle] = rotationVector(twist);
  const swing = rotationVector(rotation.clone().multiply(twist.invert()));
  return [swing[0] * x, swing[2] * z, angle * y].map(round);
}
export function rotationOf(name, [bend, side, twist]) {
  const [x, z, y] = angleSigns(name);
  const scale = Math.min(1, 180 / Math.max(1e-6, Math.hypot(bend, side)));
  return toQuaternion([bend * x * scale, 0, side * z * scale]).multiply(toQuaternion([0, twist * y, 0]));
}

// ---- 可動域 ----
const LIMITS = {
  spine: [
    [-30, 60],
    [-35, 35],
    [-40, 40]
  ],
  chest: [
    [-25, 40],
    [-25, 25],
    [-30, 30]
  ],
  head: [
    [-50, 50],
    [-40, 40],
    [-80, 80]
  ],
  UpperArm: [
    [-60, 180],
    [-45, 180],
    [-90, 90]
  ],
  LowerArm: [
    [0, 150],
    [-10, 10],
    [-80, 80]
  ],
  Hand: [
    [-80, 80],
    [-35, 35],
    [-30, 30]
  ],
  UpperLeg: [
    [-50, 130],
    [-30, 90],
    [-45, 45]
  ],
  LowerLeg: [
    [0, 150],
    [-5, 5],
    [-15, 15]
  ],
  Foot: [
    [-60, 45],
    [-20, 20],
    [-25, 25]
  ],
  // 下へずらすと床に埋まる
  hips: [
    [-150, 150],
    [0, 100],
    [-150, 150]
  ],
  Thumb: [
    [-30, 60],
    [-15, 90],
    [-30, 45]
  ],
  finger: [
    [-30, 90],
    [-15, 100],
    [-20, 20]
  ]
};
export const FULL_RANGE = [-180, 180];
const partOf = (name) => name.replace(/^(left|right)/, '');
export const limitsOf = (name) => LIMITS[partOf(name)] ?? LIMITS.finger;

const limited = (name, angles) => angles.map((v, i) => clamp(v, limitsOf(name)[i]));
export const limitRotation = (name, rotation) => rotationOf(name, limited(name, anglesOf(name, rotation)));

// コマの値とスライダーの値の変換
export const anglesFromValue = (name, value = [0, 0, 0]) =>
  isRotation(name) ? anglesOf(name, toQuaternion(value)) : value;
export const valueFromAngles = (name, angles) =>
  isRotation(name) ? fromQuaternion(rotationOf(name, angles)) : angles.map(round);

export const limitFrame = (frame) =>
  Object.fromEntries(
    Object.entries(frame).map(([name, value]) => [
      name,
      valueFromAngles(name, limited(name, anglesFromValue(name, value)))
    ])
  );
// 丸めの誤差は、可動域の中とみなす
export const isWithinLimits = (frame) =>
  Object.entries(frame).every(([name, value]) =>
    anglesFromValue(name, value).every((v, i) => Math.abs(v - clamp(v, limitsOf(name)[i])) < 1)
  );

// 反対側の関節と入れ替える（左右反転）。体の中心の関節は傾きだけを反転する
const otherSide = (name) => {
  const side = sideOf(name);
  return side ? (side === 'left' ? 'right' : 'left') + partOf(name) : name;
};
export function mirrorFrame(frame) {
  const result = {};
  for (const [name, value] of Object.entries(frame)) {
    if (isFinger(name)) result[otherSide(name)] = [...value];
    else if (name === 'hips') result.hips = [-value[0] || 0, value[1], value[2]];
    else result[otherSide(name)] = [value[0], -value[1] || 0, -value[2] || 0];
  }
  return result;
}

// ---- 手足の2つの骨の向きから、関節の回転を求める ----
// 上の骨（腕・もも）の向き。ひねりは twist（度）に保つ
const restTwist = (rest, twist) => new THREE.Quaternion().setFromAxisAngle(axis.copy(rest).negate(), twist * DEG);
export const aimUpper = (rest, direction, twist = 0) =>
  new THREE.Quaternion().setFromUnitVectors(rest, direction).multiply(restTwist(rest, twist));
// ひじは前へ、ひざは後ろへだけ曲がるように、上の骨のひねりを決める。
//   name: 上の関節の名前 / rest: 基準の姿勢での { upper, lower } の向き / upper・lower: 目標の向き
//   twist: ほぼ伸びていて、曲がる向きが決まらないときのひねり / free: 可動域で制限しない
// 向きはすべて、親の関節の座標系での単位ベクトル
export function solveLimb(name, { rest, upper, lower, twist = 0, free = false }) {
  const lowerName = name.replace('Upper', 'Lower');
  const swing = new THREE.Quaternion().setFromUnitVectors(rest.upper, upper);
  const local = lower.clone().applyQuaternion(swing.clone().invert());
  const sign = name.endsWith('Leg') ? -1 : 1;
  const bent = Math.hypot(local.x, local.z) > 0.12;
  let angle = bent ? Math.atan2(local.x * sign, local.z * sign) / DEG : twist;
  const max = limitsOf(name)[2][1];
  if (!free) angle = clamp(angle, [-max, max]);
  const rotation = swing.multiply(restTwist(rest.upper, angle));
  const upperRotation = free ? rotation : limitRotation(name, rotation);
  const target = lower.clone().applyQuaternion(upperRotation.clone().invert());
  const bend = new THREE.Quaternion().setFromUnitVectors(rest.lower, target);
  return { [name]: upperRotation, [lowerName]: free ? bend : limitRotation(lowerName, bend) };
}

// 足の裏を床と平行に保つ、足首の回転。すねが水平に近いときは、足首を曲げない
export function levelFoot(name, upper, lower, free = false) {
  const leg = upper.clone().multiply(lower);
  const upright = -axis.set(0, -1, 0).applyQuaternion(leg).y;
  const weight = THREE.MathUtils.smoothstep(upright, 0.2, 0.5);
  const rotation = new THREE.Quaternion().slerp(leg.invert(), weight);
  return free ? rotation : limitRotation(name, rotation);
}

// 体を動かしたときに、足首を置く位置。床に着けたまま、脚が届く範囲へ水平に滑らせる。
// hip: 動かした後の股関節の位置 / foot: 足首の位置 / length: 脚の長さ（y は上、z は前）
const MIN_REACH = 0.45; // 脚の長さに対する割合。これより近いと、ひざが曲がりきらない
export function placeFoot(hip, foot, length) {
  const height = hip.y - foot.y;
  const reachAt = (reach) => Math.sqrt(Math.max(0, (reach * length) ** 2 - height * height));
  const [min, max] = [reachAt(MIN_REACH), reachAt(0.999)];
  const flat = new THREE.Vector3(foot.x - hip.x, 0, foot.z - hip.z);
  const distance = flat.length();
  if (distance < min) {
    // 近すぎるときは前へ出す
    flat.z = Math.sqrt(Math.max(0, min * min - flat.x * flat.x));
  } else if (distance > max) flat.multiplyScalar(max / distance);
  return new THREE.Vector3(hip.x + flat.x, foot.y, hip.z + flat.z);
}

export const ALL_NAMES = [...JOINT_NAMES, ...FINGER_NAMES, 'hips'];
