// 参加者の状態（位置・姿勢・動作）の送信量を減らす。DOM と three.js に依存しない。
//
// createStateGate: 相手が持っている値との差がしきい値を超えたときだけ送る（dead reckoning の誤差しきい値と同じ考え方。
//   Kenny et al., "Using User Perception to Determine Suitable Error Thresholds for Dead Reckoning", ISSC 2006）。
//   変化がない間も、heartbeat 秒ごとに送る（後から参加した人への通知と、混雑で捨てられた状態の補完のため）
// compactAction: 受け取る側が既定値として補う項目を、動作から省く

export const STATE_HEARTBEAT = 0.5;
const POSITION = 0.002; // m
const ANGLE = 0.004; // ラジアン
const BLEND = 0.002;
const PHASE = 0.01;
const EMOTE_TIME = 0.05; // 秒

const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const near = (a, b, limit) => Math.abs(a - b) <= limit;

// 受け取る側が経過時間から求める項目（まばたきの時計・動作の時刻）と、別に比べる首の向きを除いた残り
function restOf(action) {
  if (!action) return 'null';
  const { blinkClock: _clock, t: _t, blend: _blend, look: _look, ...rest } = action;
  return JSON.stringify(rest);
}

export function createStateGate({ heartbeat = STATE_HEARTBEAT } = {}) {
  let sent = null;
  return {
    // 次の状態を必ず送る（参加者が加わったときなど）
    reset() {
      sent = null;
    },
    // 状態 { p, pose, action } を送るべきか。now は秒。true を返したときは、送ったものとして記録する
    shouldSend({ p, pose, action }, now) {
      const rest = restOf(action);
      const t = action?.id ? (action.t ?? 0) : 0;
      const look = action?.look ?? [];
      if (
        sent &&
        now - sent.at < heartbeat &&
        p.every((v, i) => (i === 3 ? turn(v, sent.p[3]) <= ANGLE : near(v, sent.p[i], POSITION))) &&
        pose.every((v, i) => (i === 7 ? turn(v, sent.pose[7]) <= PHASE : near(v, sent.pose[i], BLEND))) &&
        rest === sent.rest &&
        (!action?.id || near(t, sent.t + now - sent.at, EMOTE_TIME)) &&
        look.length === sent.look.length &&
        look.every((v, i) => near(v, sent.look[i], ANGLE))
      )
        return false;
      sent = { at: now, p: [...p], pose: [...pose], rest, t, look: [...look] };
      return true;
    }
  };
}

const isEmpty = (v) => v == null || (typeof v === 'object' && Object.keys(v).length === 0);
// 省いても受け取る側（multiplayer の receive）で同じ値になる項目と、その既定値の判定。
// プラグインが加えた項目は、省くと意味が変わることがあるため対象にしない
const DEFAULTS = {
  id: isEmpty,
  t: (v) => !v,
  blend: (v) => !v,
  floor: (v) => !v,
  sitHeight: (v) => !v,
  tuck: (v) => !v,
  avatarScale: (v) => Math.abs((Number.isFinite(v) ? v : 1) - 1) < 1e-6,
  blink: (v) => v !== false,
  blinkClock: isEmpty,
  expression: isEmpty,
  cloth: isEmpty,
  hidden: isEmpty,
  look: (v) => isEmpty(v) || v.every((n) => !n),
  face: isEmpty,
  hands: isEmpty,
  params: isEmpty
};
export function compactAction(action) {
  if (!action) return action;
  return Object.fromEntries(Object.entries(action).filter(([key, value]) => !DEFAULTS[key]?.(value)));
}
