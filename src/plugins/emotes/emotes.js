// エモートの動き。腕は「どちらを向くか」で指定する（アバター基準の [x, y, z]。x は体の左、y は上、z は前）。
// period（秒）は動きの1周期で、VRChat 向けの書き出しで継ぎ目なく繰り返すのに使う。時間 t（秒）で動かす。右腕の値を書けば、左腕は x を反転して使える
const mirror = ([x, y, z]) => [-x, y, z];
export const EMOTE_DEFINITIONS = {
  // 肘を肩の高さ近くまで上げ、前腕を立てて左右に振る
  wave: {
    icon: 'hand',
    duration: 2.6,
    period: (Math.PI * 2) / 9,
    aim: (t) => ({
      rightUpper: [-0.8, 0.25, 0.35],
      rightLower: [-0.25 + 0.35 * Math.sin(t * 9), 1, 0.2],
      rightPalm: [0, 0, 1]
    })
  },
  // 両腕を斜め上へ伸ばし、弾むように上下させる
  cheer: {
    icon: 'child-reaching',
    duration: 2.2,
    period: (Math.PI * 2) / 9,
    aim: (t) => {
      const up = [-0.38, 1, 0.12 + 0.12 * Math.sin(t * 9)];
      const palm = [0.4, 0, 0.6];
      return {
        rightUpper: up,
        rightLower: up,
        rightPalm: palm,
        leftUpper: mirror(up),
        leftLower: mirror(up),
        leftPalm: mirror(palm)
      };
    }
  },
  // 右腕を胸の高さでまっすぐ前へ伸ばす
  point: {
    icon: 'hand-point-right',
    duration: 2.4,
    period: 1,
    aim: () => ({ rightUpper: [-0.2, 0.05, 1], rightLower: [-0.1, 0.1, 1], rightPalm: [0.6, -1, 0] }),
    hand: 'point',
    grip: () => 1
  },
  // 脇を締めて肘を体の前で曲げ、手のひらを向かい合わせて体の中心で打ち合わせる
  clap: {
    icon: 'hands-clapping',
    duration: 2.4,
    period: (Math.PI * 2) / 15,
    aim: (t) => {
      const open = 0.5 + 0.5 * Math.sin(t * 15);
      // 前腕はわずかに内側へ向けるだけで、両手が体の中心で触れる（向けすぎると腕が交差する）
      const upper = [-0.15, -0.6, 0.8];
      const lower = [0.14 + 0.16 * (1 - open), 0.5, 0.85];
      const palm = [1, 0, 0];
      return {
        rightUpper: upper,
        rightLower: lower,
        rightPalm: palm,
        leftUpper: mirror(upper),
        leftLower: mirror(lower),
        leftPalm: mirror(palm)
      };
    }
  }
};
