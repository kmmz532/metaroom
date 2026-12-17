// 参加者から届いた状態（位置・姿勢・動作）の検証。想定外の値は既定値に置き換えるか、範囲に収める。
// DOM と three.js に依存しない
import { validateBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import { POSITION_LIMIT, COMPACT_POSITION_LIMIT } from './state-codec.js';

// 受け付ける位置の範囲の既定。通信形式で送れる範囲と同じにする
export const DEFAULT_BOUNDS = { x: COMPACT_POSITION_LIMIT, yMin: -COMPACT_POSITION_LIMIT, yMax: COMPACT_POSITION_LIMIT, z: COMPACT_POSITION_LIMIT };

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const numberIn = (value, min, max) => (Number.isFinite(value) ? clamp(value, min, max) : 0);
const isVector = (value, length) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);

// 位置と向き [x, y, z, yaw] を受け付けられるか
export function isValidPosition(p, bounds = DEFAULT_BOUNDS) {
  return (
    isVector(p, 4) &&
    Math.abs(p[0]) <= bounds.x &&
    p[1] >= bounds.yMin &&
    p[1] <= bounds.yMax &&
    Math.abs(p[2]) <= bounds.z &&
    Math.abs(p[3]) <= 10000
  );
}

// 姿勢の8つの値。最後は歩行の位相、ほかは0〜1の割合。受け付けられなければ null
export function cleanPose(pose) {
  if (!isVector(pose, 8)) return null;
  return pose.map((v, i) => (i === 7 ? clamp(v, -10000, 10000) : clamp(v, 0, 1)));
}

// 動作に渡す値（送るときと受け取るときの両方で使う）
export function cleanEmoteParams(p,positionLimit=COMPACT_POSITION_LIMIT) {
  if (!p || typeof p !== 'object') return null;
  const vector = (v, length, max) =>
    isVector(v, length) ? v.map((x) => Math.round(clamp(x, -max, max) * 1000) / 1000) : undefined;
  return {
    low: Number.isFinite(p.low) ? clamp(p.low, 0, 1) : undefined,
    target: vector(p.target, 3, 12),
    position: vector(p.position, 3, Math.min(POSITION_LIMIT,positionLimit)),
    facing: vector(p.facing, 2, Math.PI),
    // 自作のエモートの動き（emote-customize プラグイン）。内容は再生する側が確かめる
    motion: typeof p.motion === 'string' && /^[\w.-]{1,1200}$/.test(p.motion) ? p.motion : undefined
  };
}

// 手の位置。左右それぞれ [x, y, z]（x・y は0〜1、z は±0.5）
function cleanHands(hands) {
  const result = {};
  for (const side of ['left', 'right'])
    if (isVector(hands?.[side], 3))
      result[side] = hands[side].map((v, i) => (i === 2 ? clamp(v, -0.5, 0.5) : clamp(v, 0, 1)));
  return result;
}

// 届いた動作。動作がなければ null。isSharedEmote(id) は共有してよい動作か
export function cleanAction(action, { isSharedEmote = () => false,positionLimit=COMPACT_POSITION_LIMIT } = {}) {
  if (!action || typeof action !== 'object') return null;
  const face = action.face && typeof action.face === 'object' ? action.face : {};
  return {
    id: typeof action.id === 'string' && isSharedEmote(action.id) ? action.id : null,
    t: numberIn(action.t, 0, 10),
    blend: numberIn(action.blend, 0, 1),
    floor: action.floor === true,
    tuck: numberIn(action.tuck, 0, 1),
    blink: action.blink !== false,
    blinkClock: validateBlinkClock(action.blinkClock),
    expression: typeof action.expression === 'string' ? action.expression.slice(0, 64) : null,
    cloth: Array.isArray(action.cloth)
      ? action.cloth.slice(0, 32).map((i) => (Number.isInteger(i) && i >= 0 && i < 16 ? i : 0))
      : [],
    hidden: Array.isArray(action.hidden)
      ? action.hidden.slice(0, 64).filter((i) => Number.isInteger(i) && i >= 0 && i < 256)
      : [],
    look: [0, 1].map((i) => numberIn(action.look?.[i], -1.3, 1.3)),
    face: Object.fromEntries(
      Object.entries(face)
        .slice(0, 32)
        .filter(([k, v]) => k.length <= 32 && Number.isFinite(v))
        .map(([k, v]) => [k, clamp(v, 0, 1)])
    ),
    params: cleanEmoteParams(action.params,positionLimit),
    hands: cleanHands(action.hands)
  };
}
