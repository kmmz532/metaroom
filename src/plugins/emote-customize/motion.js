// 自作のエモートの動き。ポーズ（コマ）を順に切り替え、繰り返す。
//   { step, repeat, frames: [{ 関節の名前: [x, y, z], grip }] }
//     step: 1コマの時間（秒）/ repeat: 繰り返す回数 / [x, y, z]: 回転軸 × 角度（度）/ grip: 右手の握り具合（0〜1）
//   関節の名前と軸は avatar/joint-pose.js と同じ。記載のない関節は基準の姿勢とし、どのコマにもない関節は動かさない
// マルチプレイで送るため、短い文字列に変換できる。DOM に依存しない
import * as THREE from 'three';
import { JOINT_NAMES } from '../../avatar/joint-pose.js';

export const MAX_FRAMES = 6;
export const MAX_REPEAT = 10;
export const STEP_RANGE = [0.1, 3];
// 受け取る側は動作の時刻を 10 秒までしか扱わない
export const MAX_DURATION = 10;

const DEG = Math.PI / 180;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export const emptyMotion = () => ({ step: 0.5, repeat: 3, frames: [{}] });
export const motionDuration = ({ step, repeat, frames }) => Math.min(MAX_DURATION, step * repeat * frames.length);

// ---- 回転の表し方の変換 ----
const axis = new THREE.Vector3();
export function toQuaternion([x, y, z], target = new THREE.Quaternion()) {
  const angle = axis.set(x, y, z).length();
  return angle < 1e-6 ? target.identity() : target.setFromAxisAngle(axis.divideScalar(angle), angle * DEG);
}
export function fromQuaternion(q) {
  const sign = q.w < 0 ? -1 : 1;
  const sin = Math.hypot(q.x, q.y, q.z);
  if (sin < 1e-6) return [0, 0, 0];
  const scale = (sign * 2 * Math.atan2(sin, Math.abs(q.w))) / DEG / sin;
  return [q.x, q.y, q.z].map((v) => Math.round(v * scale * 10) / 10);
}
// 反対側の関節と入れ替える（左右反転）。体の中心の関節は傾きだけを反転する
const otherSide = (name) =>
  name.startsWith('left') ? `right${name.slice(4)}` : name.startsWith('right') ? `left${name.slice(5)}` : name;
export function mirrorFrame(frame) {
  const result = {};
  for (const [name, value] of Object.entries(frame))
    result[otherSide(name)] = name === 'grip' ? value : [value[0], -value[1] || 0, -value[2] || 0];
  return result;
}

// スライダーの値（前後・左右・ひねり。度）と回転の変換。
// 前後は前へ曲げる向き（ひざは後ろへ曲げる向き）、左右は体の外側を正とし、左右の手足は同じ値で対称になる
export const isTrunk = (name) => !/^(left|right)/.test(name);
function angleSigns(name) {
  const side = name.startsWith('right') ? -1 : 1;
  return [isTrunk(name) || name.endsWith('LowerLeg') ? 1 : -1, side, side];
}
const angleOrder = (name) => (isTrunk(name) ? 'YXZ' : 'XZY');
const euler = new THREE.Euler();
export function anglesOf(name, rotation) {
  const [x, z, y] = angleSigns(name);
  euler.setFromQuaternion(rotation, angleOrder(name));
  return [euler.x * x, euler.z * z, euler.y * y].map((v) => Math.round(v / DEG) || 0);
}
export function rotationOf(name, [bend, side, twist]) {
  const [x, z, y] = angleSigns(name);
  euler.set(bend * x * DEG, twist * y * DEG, side * z * DEG, angleOrder(name));
  return new THREE.Quaternion().setFromEuler(euler);
}

// ---- 文字列との変換。1つの値を 2 文字（12 ビット）で表す ----
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const CHANNELS = [...JOINT_NAMES, 'grip'];
const pack = (v) => {
  const n = Math.round(clamp(v / 180, -1, 1) * 2047) + 2048;
  return CHARS[n >> 6] + CHARS[n & 63];
};
const unpack = (text, i) => ((CHARS.indexOf(text[i]) * 64 + CHARS.indexOf(text[i + 1]) - 2048) / 2047) * 180;

export function encodeMotion({ step, repeat, frames }) {
  const head = CHARS[Math.round(step * 20)] + CHARS[repeat];
  return [
    head,
    ...frames.map((frame) =>
      CHANNELS.flatMap((name, i) => {
        const value = name === 'grip' ? [(frame.grip ?? 0) * 180, 0, 0] : frame[name];
        return value?.some((v) => v !== 0) ? CHARS[i] + value.map(pack).join('') : [];
      }).join('')
    )
  ].join('.');
}

// 形式が正しくなければ null を返す（ほかの参加者から届いた値にも使用する）
export function decodeMotion(text) {
  if (typeof text !== 'string' || !/^[\w-]{2}(\.([\w-]{7})*)+$/.test(text)) return null;
  const [head, ...parts] = text.split('.');
  if (parts.length > MAX_FRAMES) return null;
  const frames = [];
  for (const part of parts) {
    const frame = {};
    for (let i = 0; i < part.length; i += 7) {
      const name = CHANNELS[CHARS.indexOf(part[i])];
      if (!name) return null;
      const value = [1, 3, 5].map((offset) => Math.round(unpack(part, i + offset) * 10) / 10);
      if (name === 'grip') frame.grip = clamp(Math.round((value[0] / 180) * 100) / 100, 0, 1);
      else frame[name] = value;
    }
    frames.push(frame);
  }
  return {
    step: clamp(CHARS.indexOf(head[0]) / 20, ...STEP_RANGE),
    repeat: clamp(CHARS.indexOf(head[1]), 1, MAX_REPEAT),
    frames
  };
}

// 動きから、エモートの定義（joints・grip・duration）を作る。最後のコマは、そのまま終わりまで保つ
export function motionDefinition(motion) {
  const { step, repeat, frames } = motion;
  const names = JOINT_NAMES.filter((name) => frames.some((frame) => frame[name]));
  const rotations = frames.map((frame) =>
    Object.fromEntries(names.map((name) => [name, toQuaternion(frame[name] ?? [0, 0, 0])]))
  );
  const pose = Object.fromEntries(names.map((name) => [name, new THREE.Quaternion()]));
  const last = frames.length * repeat - 1;
  const at = (t) => {
    const index = clamp(Math.floor(t / step), 0, last);
    const ratio = index === last ? 0 : THREE.MathUtils.smoothstep(t / step - index, 0, 1);
    return [index % frames.length, (index + 1) % frames.length, ratio];
  };
  return {
    duration: motionDuration(motion),
    joints(t) {
      const [from, to, ratio] = at(t);
      for (const name of names) pose[name].slerpQuaternions(rotations[from][name], rotations[to][name], ratio);
      return pose;
    },
    grip(t) {
      const [from, to, ratio] = at(t);
      return THREE.MathUtils.lerp(frames[from].grip ?? 0, frames[to].grip ?? 0, ratio);
    }
  };
}
