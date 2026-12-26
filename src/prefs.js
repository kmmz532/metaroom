// 設定をブラウザーに保存する（保存できない環境では、その回だけ有効にする）
// キーの頭に付ける文字列は、アプリが HTML で指定する: <meta name="metaroom-storage-prefix" content="myroom:">
// モジュールの読み込み時に設定を読むため、JS ではなく HTML で指定する
import { carryValue } from './carry.js';

const PREFIX =
  (typeof document !== 'undefined' &&
    document.querySelector('meta[name="metaroom-storage-prefix"]')?.getAttribute('content')) ||
  'metaroom:';
// 同じサイトにあるワールドで共用する設定（common）の、キーの頭に付ける文字列
const COMMON_PREFIX = 'metaroom-common:';
const keyOf = (name, common) => (common ? COMMON_PREFIX : PREFIX) + name;

// share を付けると、ほかのワールドへ移るとき（world-link の carry）に、その id で値を引き継ぐ。
// 保存する名前がアプリごとに違っても、同じ id なら同じ設定として扱う。
// common: 同じサイトにあるワールドで、アプリごとに分けずに1つの値を共用する。初期値に戻す対象にはしない
// merge(今の値, 引き継いだ値): 省略可。保存する値を決める（既定は引き継いだ値）
// 読み込んだ設定の名前（resetPrefs で初期値に戻す）
const loadedNames = new Set();

export function loadPref(name, fallback, valid = () => true, { share, common = false, merge = (_, carried) => carried } = {}) {
  if (!common) loadedNames.add(name);
  const current = readPref(name, fallback, valid, common);
  if (!share) return current;
  const carried = carryValue(share, () => storedPref(name, common));
  if (
    carried === undefined ||
    carried === null ||
    typeof carried !== typeof fallback ||
    Array.isArray(carried) !== Array.isArray(fallback) ||
    !valid(carried)
  )
    return current;
  const value = merge(current, carried);
  savePref(name, value, { common });
  return value;
}
// 同じサイトのワールドが、それぞれの名前で保存した値のうち、名前の末尾が suffix のものを { キー: 値 } で返す
export function findPrefs(suffix) {
  const found = {};
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.endsWith(suffix) || key.startsWith(COMMON_PREFIX)) continue;
      try {
        found[key] = JSON.parse(localStorage.getItem(key));
      } catch {}
    }
  } catch {}
  return found;
}
function storedPref(name, common) {
  try {
    return JSON.parse(localStorage.getItem(keyOf(name, common))) ?? undefined;
  } catch {
    return undefined;
  }
}
function readPref(name, fallback, valid, common) {
  try {
    const raw = localStorage.getItem(keyOf(name, common));
    if (raw === null) return fallback;
    const value = JSON.parse(raw);
    return typeof value === typeof fallback && valid(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
export function savePref(name, value, { common = false } = {}) {
  try {
    localStorage.setItem(keyOf(name, common), JSON.stringify(value));
  } catch {}
}

// 選択肢から選ぶ設定。保存・読み込みと、設定画面の項目（フック filter に select を追加）をまとめて行う。
//   name: 保存する名前 / choices: 選択肢（文字列か数値）/ fallback: 既定（省略時は先頭）
//   label・optionLabel(choice): 表示名（設定画面を開くたびに呼ぶため、言語の切り替えに追従する）
//   share: ほかのワールドへ引き継ぐ id（loadPref と同じ）/ onChange(value): 変わったとき
// 戻り値: { get(), set(value) }
export function choicePref({ hooks, filter = 'settings:quality', name, choices, fallback = choices[0], label, optionLabel = String, share, onChange }) {
  let value = loadPref(name, fallback, (v) => choices.includes(v), share ? { share } : {});
  const set = (next) => {
    const choice = choices.find((c) => String(c) === String(next));
    if (choice === undefined || choice === value) return;
    value = choice;
    savePref(name, choice);
    onChange?.(choice);
  };
  hooks?.filter(filter, (items) => [
    ...items,
    {
      type: 'select',
      label: typeof label === 'function' ? label() : label,
      options: Object.fromEntries(choices.map((c) => [c, optionLabel(c)])),
      value: () => String(value),
      set
    }
  ]);
  return { get: () => value, set };
}

// 読み込んだ設定を消して初期値に戻す。keep(name) が true の設定は残す。反映にはページの読み込み直しが必要
export function resetPrefs(keep = () => false) {
  for (const name of loadedNames) {
    if (keep(name)) continue;
    try {
      localStorage.removeItem(PREFIX + name);
    } catch {}
  }
}
