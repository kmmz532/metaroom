// マルチプレイで、ホストの仲間の姿と動きをほかの参加者へ送る形式。
// 出来事（multiplayer:send）は JSON で512文字までのため、数値を丸め、入りきらなければ手の動きを省く
import { EMOTES } from './tricks.js';

export const SEND_SECONDS = 0.1;
export const STALE_SECONDS = 3; // 届かなくなった仲間を隠すまでの時間
const LIMIT = 512;
const POSITION_LIMIT = 2048;
const EXPRESSIONS = ['joy', 'surprised', 'sad'];
const round = (key, value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value);

export function cleanCompanionName(value){return typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,24):'';}
export function packState(record, { avatar, crouch, count, seated=0, name }) {
  const { id, params, expression, look, blink, ...rest } = record.action;
  const state = {
    v: avatar,
    p: [record.position.x, record.position.y, record.position.z, record.heading],
    c: crouch,
    s: seated||undefined,
    m: cleanCompanionName(name)||undefined,
    n: count,
    e: expression,
    l: Array.isArray(look) && look.some(Boolean) ? look : undefined,
    i: id,
    r: params,
    a: rest
  };
  let packed = JSON.parse(JSON.stringify(state, round));
  if (JSON.stringify(packed).length > LIMIT) packed = { ...packed, i: undefined, r: undefined };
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
  const at = raw.r?.position;
  if (raw.i === 'hotel-reach' && Array.isArray(at) && at.length === 3 && at.every((n) => Number.isFinite(n) && Math.abs(n) <= POSITION_LIMIT)) {
    action.id = raw.i;
    action.params = { position: [...at] };
  }
  return {
    avatar: typeof raw.v === 'string' && raw.v.length <= 64 ? raw.v : '',
    position: { x: raw.p[0], y: raw.p[1], z: raw.p[2] },
    heading: raw.p[3],
    crouch: raw.c === 1 ? 1 : 0,
    seated: Number.isFinite(raw.s)?Math.max(0,Math.min(1,raw.s)):0,
    name:cleanCompanionName(raw.m),
    count: Number.isSafeInteger(raw.n) ? raw.n : 0,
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
