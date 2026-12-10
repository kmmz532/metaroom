// アプリとしてのインストールとオフライン表示のため、Service Worker（metaroom/pwa/sw.js をアプリのルートに置いたもの）を登録する。
// name はキャッシュの名前の頭に付ける。ページの読み込みが終わってから登録する
export function registerPwa({ url = './sw.js', name = 'metaroom' } = {}) {
  if (!('serviceWorker' in navigator)) return;
  async function setup() {
    await navigator.serviceWorker.register(`${url}?name=${encodeURIComponent(name)}`);
    const { active } = await navigator.serviceWorker.ready;
    // 読み込み済みのファイルの一覧を渡し、次回からオフラインでも開けるようにする
    const urls = performance.getEntriesByType('resource').map((entry) => entry.name);
    active.postMessage({ type: 'cache-urls', urls: urls.filter((u) => u.startsWith('http')) });
  }
  const start = () => setup().catch((error) => console.warn('Service Worker could not be registered', error));
  if (document.readyState === 'complete') start();
  else addEventListener('load', start, { once: true });
}
