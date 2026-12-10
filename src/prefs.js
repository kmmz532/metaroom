// 設定をブラウザーに保存する（保存できない環境では、その回だけ有効にする）
// キーの頭に付ける文字列は、アプリが HTML で指定する: <meta name="metaroom-storage-prefix" content="myroom:">
// モジュールの読み込み時に設定を読むため、JS ではなく HTML で指定する
const PREFIX =
  (typeof document !== 'undefined' &&
    document.querySelector('meta[name="metaroom-storage-prefix"]')?.getAttribute('content')) ||
  'metaroom:';

export function loadPref(name, fallback, valid = () => true) {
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
