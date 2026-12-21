// 描画の頻度。画面がほとんど変わらない間は 1 フレームの処理を間引き、発熱と電池の消費を抑える。
//   操作中・カメラが動いている間: 60 fps を目安（120 Hz の画面は半分にする。画質「高」では間引かない）
//   操作がなく、カメラも止まっている間: 30 fps。1 分続くと 15 fps
//   設定画面などを開いている間: 操作の直後だけ 60 fps、ほかは 30 fps（家具の配置など、画面を開いたまま動かす操作があるため）
// フック render:rate（書き換え）で、プラグインが目安の fps を変えられる（動きの激しい場面で 60 を返すなど）
export const RATES = { active: 60, idle: 30, resting: 15 };
const IDLE_AFTER = 2500; // ms
const PAUSED_IDLE_AFTER = 300; // ms。画面を開いている間
const REST_AFTER = 60000; // ms
const STILL = 1e-3; // カメラの行列の変化がこれより小さければ、止まっているとみなす

export function createRenderPacer() {
  let lastRun = -Infinity;
  let activeAt = 0;
  const view = new Float64Array(16);
  return {
    // 操作があったことを知らせる。time は performance.now() と同じ基準（ms）
    touch(time) {
      activeAt = Math.max(activeAt, time);
    },
    // 描画に使用したカメラの行列（16 個の値）を渡す
    watch(elements, time) {
      let change = 0;
      for (let i = 0; i < 16; i++) {
        change += Math.abs(elements[i] - view[i]);
        view[i] = elements[i];
      }
      if (change > STILL) activeAt = Math.max(activeAt, time);
    },
    rate(time, { paused = false, idleDisabled = false } = {}) {
      if (idleDisabled) return RATES.active;
      const still = time - activeAt;
      if (still > REST_AFTER) return RATES.resting;
      return still > (paused ? PAUSED_IDLE_AFTER : IDLE_AFTER) ? RATES.idle : RATES.active;
    },
    // このフレームを処理するか。100 Hz の画面で 50 fps に落ちるなど、割り切れない画面で遅くならないよう早めに通す
    due(time, rate) {
      if (time - lastRun < (1000 / rate) * 0.55) return false;
      lastRun = time;
      return true;
    }
  };
}
