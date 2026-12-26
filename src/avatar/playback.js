// 届いた状態を、送信された時刻の間隔どおりに少し遅らせて再生する。届く間隔の揺れを、動きの速さに出さないためのもの。
// 遅らせる時間は届き方から決め、安定していれば短く、揺れや欠落があれば長くする。DOM と three.js に依存しない
//
//   push({ time, ... })   届いた状態を加える。time は送り手の時計（ミリ秒）
//   advance(dt)           dt 秒進め、{ from, to, mix, age, advanced } を返す。まだ届いていなければ null
//                         from から to へ mix（0〜1）だけ進んだところを表示する。age は from からの経過（秒）、
//                         advanced は今回新しく from になった状態の一覧
const MIN_DELAY = 80;
const MAX_DELAY = 200;
const WINDOW = 2000; // 届き方を調べる期間
const RESYNC = 500; // これよりずれたら、少しずつ直さずにすぐ合わせる
const SLEW = 0.2; // ずれを直すときに、再生の速さを変える割合
const MAX_GAP = 250; // これより長い間隔は、止まっていて送られなかったものとみなす

export function createPlayback({ now = () => performance.now() } = {}) {
  let clock = 0; // 受け取る側の時計
  let lastNow = now();

  function syncClock(time = now()) {
    if (!Number.isFinite(time)) return;
    if (Number.isFinite(lastNow)) clock += Math.max(0, time - lastNow);
    lastNow = time;
  }
  let play = null; // 再生している位置（送り手の時計）
  let lastPresentedClock = 0;
  let buffer = [];
  let arrivals = []; // { clock, offset: 受け取る側と送り手の時計の差, gap: 前の状態との間隔 }

  function push(state) {
    syncClock();
    const last = buffer.at(-1);
    if (last && state.time <= last.time) {
      // 順序の前後は捨てる。大きく戻ったときは、送り手の時計が変わったものとしてやり直す
      if (last.time - state.time < 1000) return;
      buffer = [];
      arrivals = [];
      play = null;
    }
    const gap = last ? state.time - last.time : 0;
    arrivals.push({ clock, offset: clock - state.time, gap: gap > MAX_GAP ? 0 : gap });
    buffer.push(state);
  }
  function target() {
    arrivals = arrivals.filter((a, i) => i === arrivals.length - 1 || clock - a.clock <= WINDOW);
    const offset = Math.min(...arrivals.map((a) => a.offset));
    const needed = Math.max(...arrivals.map((a) => a.offset - offset + a.gap));
    return clock - offset - Math.max(MIN_DELAY, Math.min(MAX_DELAY, needed));
  }
  function present() {
    const ms = Math.max(0, clock - lastPresentedClock);
    lastPresentedClock = clock;
    if (!buffer.length) return null;
    const goal = target();
    const first = play === null;
    if (first || Math.abs(goal - play - ms) > RESYNC) play = goal;
    else play += ms + Math.max(-ms * SLEW, Math.min(ms * SLEW, goal - play - ms));
    // 途切れている間は最後の状態で待つ（先へ進めると、次に届いたときに位置が飛ぶ）。
    // 長く届かないのは止まっているためとみなし、時刻だけを進める
    const end = buffer.at(-1).time;
    if (play > end && goal - end < MAX_GAP) play = end;
    const advanced = first ? [buffer[0]] : [];
    while (buffer.length > 1 && buffer[1].time <= play) {
      buffer.shift();
      advanced.push(buffer[0]);
    }
    const [from, to = from] = buffer;
    const span = to.time - from.time;
    return { from, to, mix: span ? Math.max(0, Math.min(1, (play - from.time) / span)) : 0, age: Math.max(0, (play === end ? goal : play) - from.time) / 1000, advanced };
  }
  function advance(dt) {
    // 前回の表示から dt 進める。その間に push が進めた分は dt に含まれるため、重ねて足さない
    clock = Math.max(clock, lastPresentedClock + Math.max(0, Number.isFinite(dt) ? dt : 0) * 1000);
    lastNow = now();
    return present();
  }
  function advanceTo(time = now()) {
    syncClock(time);
    return present();
  }
  return { push, advance, advanceTo };
}
