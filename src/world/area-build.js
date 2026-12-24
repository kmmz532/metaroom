// 部屋の組み立てを、起動後のフレームに分けて進める。
// 登録先 room の値の build() は、組み立ての途中で yield するジェネレーターを返す。1つの部屋につき1度だけ呼ぶ。
// 分けて進めるのは world/area-warmup.js、終わる前にその部屋へ入ったときに残りを一度に済ませるのは world/areas.js が行う
const builds = new WeakMap();

// budget（ms）の間だけ進める。組み立てが終わっていれば true
export function buildRoom(room, budget = Infinity, now = () => performance.now()) {
  if (!room?.build) return true;
  if (!builds.has(room)) {
    builds.set(room, null); // 作り始めに失敗しても、毎フレーム繰り返さない
    try {
      builds.set(room, room.build());
    } catch (error) {
      console.warn('Room build failed', error);
    }
  }
  const steps = builds.get(room);
  if (!steps) return true;
  const end = now() + budget;
  do {
    let done = true;
    try {
      ({ done } = steps.next());
    } catch (error) {
      // 失敗した組み立ては続けられない。できた所までを使う
      console.warn('Room build failed', error);
    }
    if (done) {
      builds.set(room, null);
      return true;
    }
  } while (now() < end);
  return false;
}

// 部屋の素材の読み込み（room.prepare()）を1度だけ始める。終わっていれば true
const loads = new WeakMap();
export function prepareRoom(room) {
  if (!room?.prepare) return true;
  if (!loads.has(room)) {
    const load = { done: false };
    loads.set(room, load);
    Promise.resolve()
      .then(() => room.prepare())
      .catch((error) => console.warn('Room preparation failed', error))
      .then(() => {
        load.done = true;
      });
  }
  return loads.get(room).done;
}
