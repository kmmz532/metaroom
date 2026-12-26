// 描画の解像度（画質）。高いほどくっきりするが、GPU の負荷が上がる。設定は render-quality に保存する。
// auto は standard と同じ解像度から始め、フレームの間隔が長い間だけ解像度を下げる
import { loadPref, savePref } from './prefs.js';

export const RENDER_QUALITY_LEVELS = ['auto', 'low', 'standard', 'high'];
const ratioOf = (quality, dpr) =>
  ({ auto: Math.min(dpr, 2), low: Math.min(dpr, 1) * 0.75, standard: Math.min(dpr, 2), high: Math.min(dpr, 3) })[
    quality
  ];

// フレームの間隔から解像度の倍率を決める。
// 1 フレームごとの揺れで切り替わらないよう中央値で判断し、下げる条件と戻す条件の間に幅を持たせる。
// 最低まで下げても速くならなければ、GPU 以外が原因とみなして元の解像度に戻す
const SCALES = [1, 0.85, 0.7, 0.6];
const WINDOW = 60; // 判断に使うフレーム数
const SETTLE = 10; // 切り替えた直後に測らないフレーム数
const SLOW = 20; // ms。これより長ければ下げる（50 fps 未満）
const FAST = 17.8; // ms。これより短い状態が続けば戻す
const GAP = 250; // ms。タブの切り替えや読み込みによる途切れとして除く
const RAISE_DELAY = 8000; // ms。戻すまでに速い状態が続く時間
const MAX_DELAY = 120000;

export function createResolutionScaler() {
  let level = 0;
  let samples = [];
  let skip = SETTLE;
  let clock = 0;
  let slowStart = null; // 下げ始める前の間隔
  let fastSince = null;
  let raiseDelay = RAISE_DELAY;
  let raised = false; // 直前の切り替えが、戻す切り替えだったか
  let holdUntil = 0;
  let holdDelay = 30000;

  const change = (next) => {
    level = next;
    skip = SETTLE;
    fastSince = null;
  };
  function judge(interval) {
    if (interval > SLOW) {
      fastSince = null;
      if (clock < holdUntil) return;
      if (raised) raiseDelay = Math.min(MAX_DELAY, raiseDelay * 2);
      raised = false;
      slowStart ??= interval;
      if (level < SCALES.length - 1) return change(level + 1);
      if (interval > slowStart * 0.93) {
        holdUntil = clock + holdDelay;
        holdDelay = Math.min(MAX_DELAY, holdDelay * 2);
        slowStart = null;
        change(0);
      }
      return;
    }
    slowStart = null;
    raised = false;
    if (interval >= FAST || level === 0) {
      fastSince = null;
      return;
    }
    fastSince ??= clock;
    if (clock - fastSince < raiseDelay) return;
    change(level - 1);
    raised = true;
  }
  return {
    scale: () => SCALES[level],
    // フレームの間隔（ms）を加え、今の倍率を返す
    add(interval) {
      if (!(interval > 0) || interval > GAP) {
        samples = [];
        skip = SETTLE;
        return SCALES[level];
      }
      clock += interval;
      if (skip > 0) skip--;
      else if (samples.push(interval) >= WINDOW) {
        samples.sort((a, b) => a - b);
        const median = samples[WINDOW >> 1];
        samples = [];
        judge(median);
      }
      return SCALES[level];
    }
  };
}

export function createRenderQuality(renderer) {
  const state = { quality: loadPref('render-quality', 'auto', (v) => RENDER_QUALITY_LEVELS.includes(v), { share: 'render-quality' }) };
  let scaler = createResolutionScaler();
  let held = false;
  let last = null;
  const apply = () => {
    if (renderer.xr.isPresenting) return; // VR の間は変えられない。終了後に app.js が呼ぶ
    const scale = state.quality === 'auto' && !held ? scaler.scale() : 1;
    const ratio = ratioOf(state.quality, devicePixelRatio || 1) * scale;
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
  };
  apply();
  return {
    state,
    apply,
    set(quality) {
      state.quality = quality;
      savePref('render-quality', quality);
      scaler = createResolutionScaler();
      apply();
    },
    // true の間は auto でも解像度を下げない（写真モードなど）
    hold(on) {
      held = on;
      last = null;
      apply();
    },
    // 毎フレーム、描画の前に呼ぶ。time は requestAnimationFrame の時刻（ms）。null を渡すと、その間隔は測らない
    update(time) {
      // VR の間は XR が解像度を決める
      if (time === null || state.quality !== 'auto' || held || renderer.xr.isPresenting) {
        last = null;
        return;
      }
      if (last !== null) {
        const before = scaler.scale();
        if (scaler.add(time - last) !== before) apply();
      }
      last = time;
    }
  };
}
