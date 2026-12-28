// 参加者から届いた状態（位置・姿勢・動作）の検証。想定外の値は既定値に置き換えるか、範囲に収める。
// DOM と three.js に依存しない
import { validateBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import { clampAvatarHeightScale } from '../avatar/avatar-height.js';
import { POSITION_LIMIT, COMPACT_POSITION_LIMIT } from './state-codec.js';

// 受け付ける位置の範囲の既定。通信形式で送れる範囲と同じにする
export const DEFAULT_BOUNDS = { x: POSITION_LIMIT, yMin: -POSITION_LIMIT, yMax: POSITION_LIMIT, z: POSITION_LIMIT };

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
    hand: p.hand === 'left' || p.hand === 'right' ? p.hand : undefined,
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
    sitHeight: numberIn(action.sitHeight, 0, 2),
    tuck: numberIn(action.tuck, 0, 1),
    avatarScale: clampAvatarHeightScale(action.avatarScale, 1),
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

// 送る姿勢の8つの値。足りない値は0とし、歩行の位相は1周の範囲に収める
export function packPose(source) {
  const pose = Array.from({ length: 7 }, (_, i) => numberIn(source?.[i], 0, 1));
  pose.push(Number.isFinite(source?.[7]) ? source[7] % (2 * Math.PI) : 0);
  return pose;
}

// 送る動作。桁数を抑え、受け取る側の検証（cleanAction）を通る形にする
export function packAction(action, { positionLimit = COMPACT_POSITION_LIMIT } = {}) {
  return {
    ...action,
    params: cleanEmoteParams(action.params, positionLimit),
    look: (action.look ?? []).map((v) => Math.round(v * 1000) / 1000),
    face: Object.fromEntries(
      Object.entries(action.face ?? {})
        .slice(0, 32)
        .map(([k, v]) => [k, Math.round(v * 100) / 100])
    )
  };
}

// 届いた状態 { p, pose, action, time }。位置を受け付けられなければ null。
// extend(action, raw) は、プラグインが足した項目を検証して加える
export function cleanState({ p, pose, action: raw, time }, { bounds = DEFAULT_BOUNDS, isSharedEmote, positionLimit, extend = (action) => action } = {}) {
  if (!isValidPosition(p, bounds)) return null;
  let action = cleanAction(raw, { isSharedEmote, positionLimit });
  if (action) {
    action = extend(action, raw);
    if (Number.isInteger(raw.steps) && raw.steps >= 0 && raw.steps <= 0xffffffff) action.steps = raw.steps;
  }
  return { p, pose: cleanPose(pose), action, time };
}
