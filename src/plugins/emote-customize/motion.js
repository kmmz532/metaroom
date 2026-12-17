// 自作のエモートの動き。ポーズ（コマ）を順に切り替え、繰り返す。
//   { step, repeat, frames: [{ 関節か指の名前: [a, b, c] }] }
//     step: 1コマの時間（秒）/ repeat: 繰り返す回数 / [a, b, c]: joints.js に記載
//   記載のない関節は基準の姿勢とし、どのコマにもない関節は動かさない
// マルチプレイで送るため、短い文字列に変換できる。DOM に依存しない
import * as THREE from 'three';
import { JOINT_NAMES } from '../../avatar/joint-pose.js';
import { ALL_NAMES, FINGER_NAMES, toQuaternion } from './joints.js';

export const MAX_FRAMES = 6;
export const MAX_REPEAT = 10;
export const STEP_RANGE = [0.1, 3];
// 受け取る側は動作の時刻を 10 秒までしか扱わない
export const MAX_DURATION = 10;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export const emptyMotion = () => ({ step: 0.5, repeat: 3, frames: [{}] });
export const motionDuration = ({ step, repeat, frames }) => Math.min(MAX_DURATION, step * repeat * frames.length);

// ---- 文字列との変換。1つの値を 2 文字（12 ビット）で表す ----
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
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
      ALL_NAMES.flatMap((name, i) => {
        const value = frame[name];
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
      const name = ALL_NAMES[CHARS.indexOf(part[i])];
      if (!name) return null;
      frame[name] = [1, 3, 5].map((offset) => Math.round(unpack(part, i + offset) * 10) / 10);
    }
    frames.push(frame);
  }
  return {
    step: clamp(CHARS.indexOf(head[0]) / 20, ...STEP_RANGE),
    repeat: clamp(CHARS.indexOf(head[1]), 1, MAX_REPEAT),
    frames
  };
}

// 動きから、エモートの定義（joints・fingers・offset・duration）を作る。最後のコマは、そのまま終わりまで保つ
export function motionDefinition(motion) {
  const { step, repeat, frames } = motion;
  const names = JOINT_NAMES.filter((name) => frames.some((frame) => frame[name]));
  const rotations = frames.map((frame) =>
    Object.fromEntries(names.map((name) => [name, toQuaternion(frame[name] ?? [0, 0, 0])]))
  );
  const pose = Object.fromEntries(names.map((name) => [name, new THREE.Quaternion()]));
  const between = (from, to, name, ratio) => {
    const [a, b] = [frames[from][name] ?? [0, 0, 0], frames[to][name] ?? [0, 0, 0]];
    return a.map((v, i) => THREE.MathUtils.lerp(v, b[i], ratio));
  };
  const fingerNames = FINGER_NAMES.filter((name) => frames.some((frame) => frame[name]));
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
    fingers(t) {
      const [from, to, ratio] = at(t);
      const values = {};
      for (const name of fingerNames) values[name] = between(from, to, name, ratio);
      return values;
    },
    offset(t) {
      const [from, to, ratio] = at(t);
      return between(from, to, 'hips', ratio).map((v) => v / 100);
    }
  };
}
