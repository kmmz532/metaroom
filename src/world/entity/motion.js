// 1つの物の表示位置。刻みの間を補間し、確定結果との差は一瞬で飛ばさず、短い時間で吸収する。
const SETTLE = 0.1; // 差が約1/3になるまでの秒数
const SNAP = 2; // これ以上離れたら、すぐ移す
const AXES = ['x', 'y', 'z'];

export class Motion {
  constructor(position) {
    this.previous = { ...position };
    this.current = { ...position };
    this.offset = { x: 0, y: 0, z: 0 };
  }
  stepped(position) {
    // 1刻みで離れた所へ移った物は、途中を滑らせない
    const far = Math.hypot(...AXES.map((k) => position[k] - this.current[k])) > SNAP;
    this.previous = far ? { ...position } : this.current;
    this.current = { ...position };
  }
  // 補間か、差の吸収が残っているか
  get moving() {
    return AXES.some((k) => this.current[k] !== this.previous[k] || Math.abs(this.offset[k]) > 1e-3);
  }
  // difference: 先に動かした結果 − 確定後に計算し直した結果
  corrected(difference) {
    for (const k of AXES) {
      this.previous[k] -= difference[k];
      this.current[k] -= difference[k];
      this.offset[k] += difference[k];
    }
    if (Math.hypot(...AXES.map((k) => this.offset[k])) > SNAP) this.offset = { x: 0, y: 0, z: 0 };
  }
  // 手を離した物を、最後に見えていた位置 shown から滑らかに続ける。position は今の sample の結果
  continueFrom(shown, position) {
    const gap = AXES.map((k) => shown[k] - position[k]);
    if (Math.hypot(...gap) > SNAP) return position;
    AXES.forEach((k, i) => { this.offset[k] += gap[i]; });
    return shown;
  }
  // alpha: 前の刻みから次の刻みまでの進み具合（0〜1）
  sample(alpha, dt) {
    const keep = Math.exp(-dt / SETTLE);
    const shown = {};
    for (const k of AXES) {
      this.offset[k] *= keep;
      shown[k] = this.previous[k] + (this.current[k] - this.previous[k]) * alpha + this.offset[k];
    }
    return shown;
  }
}
