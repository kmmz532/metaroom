// ほかのワールド（別の URL の metaroom）へ移るときに、設定と標準アバターの選択を引き継ぐ。
// localStorage はオリジンごとに分かれるため、URL の # の後ろに値を付けて渡す（# の後ろはサーバーへ送られない）。
// 引き継ぐのは、両方のワールドが同じ id で登録した値だけとする（共通のプラグインの設定など）。
//
// どのワールドから移ってきたときも受け取る。値の検証は、それぞれの値を登録した側で行う
//
// 新しいタブで開いたときは、元のタブが残るため、URL に入らない大きい値（ファイルのアバターなど）を
// postMessage で直接渡す（carryLater）。受け取る側は、開いたタブ（opener）と出発したページのオリジンが一致するものだけを受け取る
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
const laterReaders = new Map();
// URL に付ける、postMessage で後から値を渡す目印
const CHANNEL = '$channel';
const READY = 'metaroom-carry-ready';
const VALUES = 'metaroom-carry-values';
export const CHANNEL_TIMEOUT_MS = 60 * 1000;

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
// 今の値をまとめて、移る先の URL に付ける文字列にする。channel を付けると、carryLater の値を後から送る目印も付ける
export const carryHash = ({ channel = false } = {}) =>
  encodeCarry({
    ...(channel && laterReaders.size > 0 ? { [CHANNEL]: true } : {}),
    ...Object.fromEntries([...readers].map(([id, read]) => [id, read()]))
  });

// 開いたタブから受け取る値（1 回だけ待つ）。目印がないときや、確かめられないときは空のオブジェクト
let laterValues = null;
export function receiveLater({ win = typeof window === 'undefined' ? null : window, timeout = CHANNEL_TIMEOUT_MS } = {}) {
  if (laterValues) return laterValues;
  const opener = win?.opener;
  const from = incoming?.from;
  if (!incoming?.values[CHANNEL] || !opener || !from) return (laterValues = Promise.resolve({}));
  laterValues = new Promise((resolve) => {
    const finish = (values) => {
      clearTimeout(timer);
      win.removeEventListener('message', onMessage);
      // 受け取った後は、元のタブとのつながりを切る
      win.opener = null;
      resolve(values);
    };
    const onMessage = (e) => {
      if (e.source !== opener || e.origin !== from || e.data?.type !== VALUES) return;
      const values = e.data.values;
      finish(values !== null && typeof values === 'object' && !Array.isArray(values) ? values : {});
    };
    const timer = setTimeout(() => finish({}), timeout);
    win.addEventListener('message', onMessage);
    opener.postMessage({ type: READY }, from);
  });
  return laterValues;
}

// 新しいタブで開いた先にだけ渡す値を登録する。read() は送る値（Promise でもよい。undefined なら送らない）。
// 受け取った値を解決する Promise を返す（なければ undefined）。値の検証は呼び出す側で行う
export function carryLater(id, read) {
  laterReaders.set(id, read);
  return receiveLater().then((values) => (Object.hasOwn(values, id) ? values[id] : undefined));
}

// 開いたタブ（target）から準備ができたと知らせが来たら、carryLater の値を送る。待つのをやめる関数を返す
export function offerLater(target, origin, { win = window, timeout = CHANNEL_TIMEOUT_MS } = {}) {
  if (!target || laterReaders.size === 0) return () => {};
  const stop = () => {
    clearTimeout(timer);
    win.removeEventListener('message', onMessage);
  };
  const onMessage = async (e) => {
    if (e.source !== target || e.origin !== origin || e.data?.type !== READY) return;
    stop();
    const values = {};
    for (const [id, read] of laterReaders) {
      try {
        const value = await read();
        if (value !== undefined) values[id] = value;
      } catch (error) {
        console.warn('引き継ぐ値を用意できませんでした', id, error);
      }
    }
    target.postMessage({ type: VALUES, values }, origin);
  };
  const timer = setTimeout(stop, timeout);
  win.addEventListener('message', onMessage);
  return stop;
}
