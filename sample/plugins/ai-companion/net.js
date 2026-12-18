// マルチプレイで、ホストの仲間の姿と動きをほかの参加者へ送る形式。
// 出来事（multiplayer:send）は JSON で512文字までのため、数値を丸め、入りきらなければ手の動きを省く
import { cleanPose } from 'metaroom/multiplayer/remote-action.js';
import { compactAction } from 'metaroom/multiplayer/state-gate.js';
import { EMOTES } from './tricks.js';

export const SEND_SECONDS = 0.1;
export const STALE_SECONDS = 3; // 届かなくなった仲間を隠すまでの時間
const LIMIT = 512;
const POSITION_LIMIT = 2048;
const EXPRESSIONS = ['joy', 'surprised', 'sad'];
const round = (key, value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value);

export function cleanCompanionName(value){return typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,24):'';}
// pose・歩数・動作の時刻は、ほかの参加者の状態（multiplayer の state）と同じ意味
export function packState(record, { avatar, pose, name, time = performance.now() }) {
  const { id, params, expression, look, blink, steps, t, blend, ...rest } = compactAction(record.action);
  const state = {
    v: avatar,
    w: Math.round(time),
    p: [record.position.x, record.position.y, record.position.z, record.heading],
    q: pose.map((v,i)=>Math.round((i===7?v%(2*Math.PI):v)*100)/100),
    k: steps,
    m: cleanCompanionName(name)||undefined,
    t: id ? t : undefined,
    e: expression,
    l: Array.isArray(look) && look.some(Boolean) ? look : undefined,
    i: id,
    r: params,
    a: rest
  };
  let packed = JSON.parse(JSON.stringify(state, round));
  if (JSON.stringify(packed).length > LIMIT) packed = { ...packed, i: undefined, r: undefined, t: undefined };
  if(JSON.stringify(packed).length>LIMIT)delete packed.m;
  if (JSON.stringify(packed).length > LIMIT) delete packed.l;
  return packed;
}

// 届いた値を検査する。使えなければ null。a（ゲームの項目）は、ゲームのフック multiplayer:receive-action が検査する
export function readState(raw) {
  if (!raw || !Array.isArray(raw.p) || raw.p.length !== 4 || !raw.p.every((n) => Number.isFinite(n) && Math.abs(n) <= POSITION_LIMIT)) return null;
  const extra = raw.a && typeof raw.a === 'object' && !Array.isArray(raw.a) ? raw.a : {};
  const action = { blink: true, look: [0, 1].map(i => Number.isFinite(raw.l?.[i]) ? Math.max(-1.3, Math.min(1.3, raw.l[i])) : 0) };
  if (typeof extra.area === 'string' && extra.area.length <= 64) action.area = extra.area;
  if (EXPRESSIONS.includes(raw.e)) action.expression = raw.e;
  if (EMOTES.includes(raw.i) || raw.i === 'hotel-exhaustion') action.id = raw.i;
  if (Number.isSafeInteger(raw.k) && raw.k >= 0 && raw.k <= 0xffffffff) action.steps = raw.k;
  if (Number.isFinite(raw.t)) action.t = Math.max(0, Math.min(10, raw.t));
  if (Number.isFinite(extra.tuck)) action.tuck = Math.max(0, Math.min(1, extra.tuck));
  if (extra.floor === true) action.floor = true;
  const at = raw.r?.position;
  if (raw.i === 'hotel-reach' && Array.isArray(at) && at.length === 3 && at.every((n) => Number.isFinite(n) && Math.abs(n) <= POSITION_LIMIT)) {
    action.id = raw.i;
    action.params = { position: [...at] };
  }
  return {
    avatar: typeof raw.v === 'string' && raw.v.length <= 64 ? raw.v : '',
    p: [...raw.p],
    pose: cleanPose(raw.q),
    time: Number.isFinite(raw.w) ? raw.w : undefined,
    name:cleanCompanionName(raw.m),
    action,
    raw: { ...extra, hotelReach: raw.r }
  };
}

// 呼び掛けを読む。ほかの人がいる部屋では、「AI」と呼ばれた発言だけを仲間への言葉とみなす
const NAME = /(^|[^A-Za-zＡ-Ｚａ-ｚ])(AI|ＡＩ)(くん|ちゃん|さん)?(?![A-Za-zＡ-Ｚａ-ｚ])/i;
export function addressed(text, crowded, name='') {
  const plain=text.trim();
  const custom=cleanCompanionName(name);
  if(custom&&plain.toLowerCase().startsWith(custom.toLowerCase())){
    const rest=plain.slice(custom.length);
    if(/^(?:くん|ちゃん|さん|[、,，\s:：!！]|$)/.test(rest))return rest.replace(/^(くん|ちゃん|さん)?[、,，\s:：!！]*/,'').trim();
  }
  if (!crowded) return text;
  return NAME.test(text) ? text.replace(NAME, '$1').replace(/^[、,，\s:：!！]+|[、,，\s]+$/g, '') : null;
}
