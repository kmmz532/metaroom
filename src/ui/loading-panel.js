// 読み込み進捗の表示（重い処理の合間に描画を挟み、固まって見えないようにする）。
// 見た目は利用する側の CSS の .loading-* で定義する
export const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

// 直前に変えた表示が、実際に画面へ出るまで待つ。画面を止める処理を始める前に使う。
// 隠れたタブでは描画のフレームが来ないため、一定の時間で先へ進む
export const painted = () =>
  Promise.race([nextFrame().then(nextFrame), new Promise((resolve) => setTimeout(resolve, 300))]);

// 終わりの時期が分からない処理の帯。transform のアニメーションのため、処理が止まっている間も動き続ける
export function createBusyTrack() {
  const track = document.createElement('div');
  track.className = 'loading-track';
  const shimmer = document.createElement('div');
  shimmer.className = 'loading-shimmer';
  shimmer.animate?.([{ transform: 'translateX(-100%)' }, { transform: 'translateX(250%)' }], {
    duration: 1100,
    iterations: Infinity
  });
  track.append(shimmer);
  return track;
}

// 区間ごとの経過時間を記録するストップウォッチ。end() でまとめて log に渡す
export function createStopwatch(label, log = () => {}) {
  const start = performance.now();
  let last = start;
  const laps = {};
  return {
    lap(name) {
      const now = performance.now();
      laps[name] = (laps[name] || 0) + Math.round(now - last);
      last = now;
    },
    end(extra = {}) {
      log({ [label]: { ...laps, 合計: Math.round(performance.now() - start), ...extra } });
    }
  };
}

// stages は { 工程名: [開始の割合, 終了の割合] }、names は { 工程名: 表示する文 }。
// 工程ごとの所要時間（ミリ秒）は、hide() のときに log に渡す
export function createLoadingPanel({ stages, names, log = () => {}, parent = document.body }) {
  const div = (className) => Object.assign(document.createElement('div'), { className });
  const el = div('loading-panel center-x');
  const label = div('');
  const detail = div('loading-detail');
  const track = div('loading-track');
  const bar = div('loading-bar');
  // 処理中であることを示す流れる帯。transform のアニメーションはメインスレッドが
  // 解析で止まっている間も動き続けるため、固まっていないことが分かる
  const shimmer = div('loading-shimmer');
  shimmer.animate([{ transform: 'translateX(-100%)' }, { transform: 'translateX(250%)' }], {
    duration: 1100,
    iterations: Infinity
  });
  track.append(bar, shimmer);
  el.append(label, detail, track);
  parent.appendChild(el);

  let timings = {};
  let currentStage = null;
  let stageStart = 0;
  const finishStage = () => {
    if (currentStage) timings[currentStage] = (timings[currentStage] || 0) + Math.round(performance.now() - stageStart);
  };
  return {
    show() {
      el.style.display = 'block';
      bar.style.width = '0';
      timings = {};
      currentStage = null;
    },
    hide() {
      el.style.display = 'none';
      finishStage();
      currentStage = null;
      log({ ...timings, total: Object.values(timings).reduce((x, y) => x + y, 0) });
    },
    set(stage, ratio = 0, text = '') {
      if (stage !== currentStage) {
        finishStage();
        currentStage = stage;
        stageStart = performance.now();
      }
      const [a, b] = stages[stage];
      const done = a + (b - a) * Math.min(1, ratio);
      label.textContent = `${names[stage]}（${Math.round(done * 100)}%）`;
      detail.textContent = text;
      bar.style.width = `${done * 100}%`;
    },
    dispose() {
      el.remove();
      currentStage = null;
      timings = {};
    }
  };
}
