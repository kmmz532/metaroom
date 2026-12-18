// エリアの組み立てを、起動後のフレームに分けて進める。
// 登録先 area の値の build() は、組み立ての途中で yield するジェネレーターを返す。1つのエリアにつき1度だけ呼ぶ。
// 分けて進めるのは world/area-warmup.js、終わる前にそのエリアへ入ったときに残りを一度に済ませるのは world/areas.js が行う
const builds = new WeakMap();

// budget（ms）の間だけ進める。組み立てが終わっていれば true
export function buildArea(area, budget = Infinity, now = () => performance.now()) {
  if (!area?.build) return true;
  if (!builds.has(area)) builds.set(area, area.build());
  const steps = builds.get(area);
  if (!steps) return true;
  const end = now() + budget;
  do {
    let done = true;
    try {
      ({ done } = steps.next());
    } catch (error) {
      // 失敗した組み立ては続けられない。できた所までを使う
      console.warn('Area build failed', error);
    }
    if (done) {
      builds.set(area, null);
      return true;
    }
  } while (now() < end);
  return false;
}

// エリアの素材の読み込み（area.prepare()）を1度だけ始める。終わっていれば true
const loads = new WeakMap();
export function loadArea(area) {
  if (!area?.prepare) return true;
  if (!loads.has(area)) {
    const load = { done: false };
    loads.set(area, load);
    Promise.resolve()
      .then(() => area.prepare())
      .catch((error) => console.warn('Area preparation failed', error))
      .then(() => {
        load.done = true;
      });
  }
  return loads.get(area).done;
}
