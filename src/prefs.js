// 設定をブラウザーに保存する（保存できない環境では、その回だけ有効にする）
// キーの頭に付ける文字列は、アプリが HTML で指定する: <meta name="metaroom-storage-prefix" content="myroom:">
// モジュールの読み込み時に設定を読むため、JS ではなく HTML で指定する
import { carryValue } from './carry.js';

const PREFIX =
  (typeof document !== 'undefined' &&
    document.querySelector('meta[name="metaroom-storage-prefix"]')?.getAttribute('content')) ||
  'metaroom:';

// share を付けると、ほかのワールドへ移るとき（world-link の carry）に、その id で値を引き継ぐ。
// 保存する名前がアプリごとに違っても、同じ id なら同じ設定として扱う。
// merge(今の値, 引き継いだ値): 省略可。保存する値を決める（既定は引き継いだ値）
export function loadPref(name, fallback, valid = () => true, { share, merge = (_, carried) => carried } = {}) {
  const current = readPref(name, fallback, valid);
  if (!share) return current;
  const carried = carryValue(share, () => storedPref(name));
  if (
    carried === undefined ||
    carried === null ||
    typeof carried !== typeof fallback ||
    Array.isArray(carried) !== Array.isArray(fallback) ||
    !valid(carried)
  )
    return current;
  const value = merge(current, carried);
  savePref(name, value);
  return value;
}
function storedPref(name) {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + name)) ?? undefined;
  } catch {
    return undefined;
  }
}
function readPref(name, fallback, valid) {
  try {
    const raw = localStorage.getItem(PREFIX + name);
    if (raw === null) return fallback;
    const value = JSON.parse(raw);
    return typeof value === typeof fallback && valid(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
export function savePref(name, value) {
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
  } catch {}
}
