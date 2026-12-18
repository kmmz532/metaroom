// ゲームの外での動き方。follow: ついていく、wait: その場で待つ、wander: その場の周りを歩き回る、auto: おまかせ
export const STYLES = ['follow', 'wait', 'wander', 'auto'];
export const DEFAULT_STYLE = 'auto';
const IDLE_SECONDS = 6;
const FAR_METERS = 3.5;
const MOVING_SPEED = 0.4;

// decide は 'follow'・'stay'・'roam' を返す。roam のときの中心は anchor
export function createStyle({ idleSeconds = IDLE_SECONDS, farMeters = FAR_METERS } = {}) {
  let still = 0, last = null, anchor = null;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  return {
    reset() {
      still = 0;
      last = null;
      anchor = null;
    },
    decide(style, dt, friend, self) {
      const moved = last ? distance(friend, last) : 0;
      last = { x: friend.x, z: friend.z };
      still = dt > 0 && moved > dt * MOVING_SPEED ? 0 : still + dt;
      if (style === 'wait') return 'stay';
      if (style === 'follow') return 'follow';
      if (style === 'wander') {
        anchor ??= { x: self.x, z: self.z };
        return 'roam';
      }
      // おまかせ: プレイヤーがしばらく立ち止まっていれば、その近くを歩き回る
      if (still < idleSeconds || distance(friend, self) > farMeters) {
        anchor = null;
        return 'follow';
      }
      anchor ??= { x: friend.x, z: friend.z };
      return 'roam';
    },
    get anchor() {
      return anchor;
    }
  };
}
