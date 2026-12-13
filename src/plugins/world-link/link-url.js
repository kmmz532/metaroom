// 移る先の URL に付ける値（着く場所と出発したページ）
export const PARAMS = { spawn: 'metaroom-spawn', from: 'metaroom-from' };

// 移る先の URL（spawn と from を付ける）
export function linkUrl(link, { from, base }) {
  const url = new URL(link.url, base);
  if (link.spawn) url.searchParams.set(PARAMS.spawn, link.spawn);
  if (from) url.searchParams.set(PARAMS.from, from);
  return url;
}

// 開かれた URL から着いた場所を読む（どちらもなければ null）
export function readArrival(search) {
  const params = new URLSearchParams(search);
  const spawn = params.get(PARAMS.spawn);
  const from = params.get(PARAMS.from);
  return spawn || from ? { spawn, from } : null;
}
