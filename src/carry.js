// ほかのワールド（別の URL の metaroom）へ移るときに、設定と標準アバターの選択を引き継ぐ。
// localStorage はオリジンごとに分かれるため、URL の # の後ろに値を付けて渡す（# の後ろはサーバーへ送られない）。
// 引き継ぐのは、両方のワールドが同じ id で登録した値だけとする（共通のプラグインの設定など）。
//
// どのワールドから移ってきたときも受け取る。値の検証は、それぞれの値を登録した側で行う
const PREFIX = '#metaroom-carry=';
export const MAX_CARRY_LENGTH = 64 * 1024;

const originOf = (url) => {
  try {
    const { origin } = new URL(url);
    return origin === 'null' ? null : origin;
  } catch {
    return null;
  }
};

// 値を URL の # の後ろの文字列にする。長すぎるときは、大きい値から除く
export function encodeCarry(values, max = MAX_CARRY_LENGTH) {
  const size = ([, value]) => JSON.stringify(value).length;
  const entries = Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .sort((a, b) => size(a) - size(b));
  while (entries.length) {
    const hash = PREFIX + encodeURIComponent(JSON.stringify(Object.fromEntries(entries)));
    if (hash.length <= max) return hash;
    entries.pop();
  }
  return '';
}

// # の後ろの文字列を読む。壊れているときは null。from は出発したページのオリジン（分からなければ null）
export function decodeCarry(hash, referrer = '') {
  if (!hash.startsWith(PREFIX)) return null;
  try {
    const values = JSON.parse(decodeURIComponent(hash.slice(PREFIX.length)));
    return values !== null && typeof values === 'object' && !Array.isArray(values) 
      ? { from: originOf(referrer), values }
      : null;
  } catch {
    return null;
  }
}

function receive() {
  if (typeof document === 'undefined' || typeof location === 'undefined') return null;
  if (!location.hash?.startsWith(PREFIX)) return null;
  const { hash, pathname, search } = location;
  history.replaceState(history.state, '', pathname + search);
  return decodeCarry(hash, document.referrer);
}

const incoming = receive();
const readers = new Map();

// 引き継ぐ値を登録する。read() は送る値（undefined なら送らない）。
// 受け取った値があれば 1 度だけ返す（なければ undefined）。値の検証は呼び出す側で行う
export function carryValue(id, read) {
  readers.set(id, read);
  if (!incoming || !Object.hasOwn(incoming.values, id)) return undefined;
  const value = incoming.values[id];
  delete incoming.values[id];
  return value;
}
// 出発したページのオリジン（引き継いでいないときと、分からないときは null）
export const carriedFrom = () => incoming?.from ?? null;
// 今の値をまとめて、移る先の URL に付ける文字列にする
export const carryHash = () => encodeCarry(Object.fromEntries([...readers].map(([id, read]) => [id, read()])));
