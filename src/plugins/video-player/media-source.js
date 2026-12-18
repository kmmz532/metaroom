const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com']);

// URL を、映し方（YouTube の埋め込みか動画ファイルか）に分ける。使えない URL は null
export function mediaSource(text) {
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (['nicovideo.jp', 'www.nicovideo.jp', 'sp.nicovideo.jp', 'nico.ms', 'embed.nicovideo.jp'].includes(host)) {
    const match = url.pathname.match(/^(?:\/watch|\/embed\/watch)?\/(sm\d+|so\d+|nm\d+)\/?$/);
    if (!match) return null;
    return { kind: 'niconico', url: `https://embed.nicovideo.jp/watch/${match[1]}?autoplay=1` };
  }
  if (!YOUTUBE_HOSTS.has(host)) return { kind: 'video', url: url.href };
  const path = url.pathname.split('/');
  const id =
    host === 'youtu.be'
      ? path[1]
      : url.pathname === '/watch'
        ? url.searchParams.get('v')
        : /^(embed|shorts|live)$/.test(path[1] ?? '')
          ? path[2]
          : null;
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  return { kind: 'youtube', url: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1` };
}
