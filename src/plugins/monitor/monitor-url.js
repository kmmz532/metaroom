// モニターのアドレス欄に入力した URL の扱い
// 入力した文字列を URL にする。https:// がなければ付ける。空なら null
export function normalizeUrl(text) {
  const t = text.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  return `https://${t}`;
}
// YouTube の通常のページは iframe での表示を拒否するため、動画の URL は埋め込み用プレーヤーの URL に置き換える。
// 動画の URL でなければ null を返す
export function youtubeEmbedUrl(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = url.pathname.slice(1);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id =
      url.pathname === '/watch'
        ? url.searchParams.get('v')
        : (url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/) || [])[1];
  }
  if (!id || !/^[\w-]+$/.test(id)) return null;
  const embed = new URL(`https://www.youtube.com/embed/${id}`);
  const list = url.searchParams.get('list');
  if (list) embed.searchParams.set('list', list);
  // 開始位置（90、90s、1h2m3s の形式）
  const t = (url.searchParams.get('t') || url.searchParams.get('start') || '').match(
    /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/
  );
  const start = t ? (t[1] || 0) * 3600 + (t[2] || 0) * 60 + Number(t[3] || 0) : 0;
  if (start) embed.searchParams.set('start', start);
  return embed.href;
}
