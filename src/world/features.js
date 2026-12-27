// 置く物に付ける機能（当たり判定・操作・座席）。箱・看板・モデルなど、どの物でも同じ指定で使える。
// 機能を増やすときは、FEATURES に1項目を加える。検査・取り付け・取り外しは、すべての物に適用される。
//   parse(値): 指定を検査して、取り付けに使う形にする
//   attach(env, owner, object, spec): 部屋へ登録し、remove() を持つ物を返す。owner は操作の run に渡す物
import { checkKeys, positive } from './options.js';

const INTERACT_KEYS = new Set(['verb', 'name', 'run', 'reach', 'approach', 'available', 'front', 'examine']);
function normalizeInteract(interact) {
  const specs = (Array.isArray(interact) ? interact : [interact]).map((spec, i) => {
    const value = typeof spec === 'function' ? { run: spec } : spec;
    checkKeys('addInteractable', value, INTERACT_KEYS);
    const { verb = '調べる', name, run, reach, approach, available, front, examine = false } = value;
    if (typeof run !== 'function' && !(examine && run === undefined))
      throw new Error('addInteractable: run（操作したときに呼ぶ関数）か examine: true（手に取って見る）が必要です');
    if (reach !== undefined) positive('addInteractable', 'reach', reach);
    if (available !== undefined && typeof available !== 'function')
      throw new Error('addInteractable: available は関数で指定してください');
    return { verb: String(verb), name: name === undefined ? undefined : String(name), run, reach, approach, available, front, examine: Boolean(examine), key: i };
  });
  if (!specs.length) throw new Error('addInteractable: 操作を1つ以上指定してください');
  return specs;
}

const SEAT_KEYS = new Set(['yaw', 'faceYaw', 'height', 'seatY', 'offset', 'approachYaw', 'count']);
function normalizeSeat(options = true) {
  const value = options === true ? {} : options;
  checkKeys('addSeat', value, SEAT_KEYS);
  const { yaw, faceYaw, height, seatY, offset = [0, 0], approachYaw, count } = value;
  if (yaw !== undefined && faceYaw !== undefined && yaw !== faceYaw)
    throw new Error('addSeat: yaw と faceYaw は同じ意味なので、どちらか一方で指定してください');
  if (height !== undefined && seatY !== undefined && height !== seatY)
    throw new Error('addSeat: height と seatY は同じ意味なので、どちらか一方で指定してください');
  const facing = faceYaw ?? yaw;
  const top = seatY ?? height;
  for (const [name, v] of [['yaw', facing], ['height', top], ['approachYaw', approachYaw]])
    if (v !== undefined && !Number.isFinite(v)) throw new Error(`addSeat: ${name} は数で指定してください`);
  if (top !== undefined && top <= 0) throw new Error('addSeat: height は正の数で指定してください');
  if (count !== undefined && (!Number.isInteger(count) || count < 1)) throw new Error('addSeat: count（並んで座れる人数）は 1 以上の整数で指定してください');
  const off = Array.isArray(offset) ? offset : [offset?.x, offset?.z];
  if (off.length !== 2 || off.some((v) => !Number.isFinite(v)))
    throw new Error('addSeat: offset は [x, z] の数で指定してください');
  return { facing, top, offset: off, approachYaw, count };
}

const COLLIDER_KEYS = new Set(['top', 'margin', 'follow', 'mode']);
function normalizeCollider(options = {}) {
  const value = options === true ? {} : options;
  checkKeys('addCollider', value, COLLIDER_KEYS);
  // StaticObject の当たり判定は硬い（hard）が原則。柔らかく・無しにしたい物は
  // EntityObject（static collider）か AvatarEntity（collider）で設計する
  if (value.mode !== undefined && value.mode !== 'hard')
    throw new Error(`addCollider: StaticObject の当たり判定は硬い（hard）が原則です（mode: ${value.mode}）。柔らかい・なしは EntityObject / AvatarEntity で設計してください`);
  const { top = true, margin = 0, follow = false } = value;
  if (!Number.isFinite(margin) || margin < 0)
    throw new Error(`addCollider: margin は 0 以上の数で指定してください（${margin}）`);
  return { top: Boolean(top), margin, follow: Boolean(follow) };
}

export const FEATURES = Object.freeze({
  collider: { parse: normalizeCollider, attach: (env, owner, object, spec) => env.registerCollider(object, spec) },
  interact: { parse: normalizeInteract, attach: (env, owner, object, spec) => env.registerInteractable(owner, object, spec) },
  seat: { parse: normalizeSeat, attach: (env, owner, object, spec) => env.registerSeat(object, spec) }
});
export const FEATURE_KEYS = Object.freeze(Object.keys(FEATURES));

// 指定から機能の部分を取り出して検査する。false・null は付けない。defaults は省略したときの値
export function parseFeatures(options, defaults = {}) {
  const specs = {};
  for (const [key, { parse }] of Object.entries(FEATURES)) {
    const value = options[key] === undefined ? defaults[key] : options[key];
    if (value) specs[key] = parse(value);
  }
  return specs;
}

export function detachFeatures(handles) {
  for (const handle of Object.values(handles ?? {}).reverse()) handle.remove();
}

// すべて付けるか、1つも付けないかのどちらかにする
export function attachFeatures(env, owner, object, specs) {
  const handles = {};
  try {
    for (const [key, spec] of Object.entries(specs)) handles[key] = FEATURES[key].attach(env, owner, object, spec);
  } catch (error) {
    detachFeatures(handles);
    throw error;
  }
  return handles;
}
