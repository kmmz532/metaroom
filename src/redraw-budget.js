// 映り込みなど、1 フレームの中で場面をもう一度描く処理の頻度。
// 描くのにかかった時間に応じて間隔を空け、遅い端末でも全体の時間に占める割合を share 以下に抑える。
// options
//   share: 使用してよい時間の割合（0〜1）/ longest: 間隔の上限（ms）/ now: 時刻（ms）を返す関数
// 戻り値の run(draw, minimum) は、minimum（ms）と予算の間隔の両方が過ぎていれば draw を呼び、呼んだかを返す
const SMOOTHING = 0.25; // 1 回だけ長くかかったときに、間隔が急に延びないようにする

export function createRedrawBudget({ share = 0.12, longest = 250, now = () => performance.now() } = {}) {
  let last = -Infinity;
  let cost = null;
  const interval = () => (cost === null ? 0 : Math.min(longest, cost / share));
  return {
    interval,
    run(draw, minimum = 0) {
      const start = now();
      if (start - last < Math.max(minimum, interval())) return false;
      draw();
      const spent = now() - start;
      // 最初の 1 回はシェーダーの準備などを含むため、目安に使用しない
      if (last !== -Infinity) cost = cost === null ? spent : cost + (spent - cost) * SMOOTHING;
      last = start;
      return true;
    }
  };
}
