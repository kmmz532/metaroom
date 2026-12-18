// ゲームの外での動き方。follow: ついていく、wait: その場で待つ、wander: その場の周りを歩き回る、
// auto: おまかせ（プレイヤーについていかず、エリアの中を自由に歩き回る）
export const STYLES = ['follow', 'wait', 'wander', 'auto'];
export const DEFAULT_STYLE = 'auto';
// おまかせでは歩き回る範囲を決めない
export const ROAM_RADIUS = Infinity;

// decide は 'follow'・'stay'・'roam' を返す。roam のときの中心は anchor（歩き回り始めた位置）
export function createStyle() {
  let anchor = null;
  return {
    reset() {
      anchor = null;
    },
    decide(style, self) {
      if (style === 'wait') return 'stay';
      if (style === 'follow') return 'follow';
      anchor ??= { x: self.x, z: self.z };
      return 'roam';
    },
    get anchor() {
      return anchor;
    }
  };
}
