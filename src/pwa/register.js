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

// Vite のプラグイン。開発中は /sw.js を返し、ビルドでは sw.js を出力する
export function servePwaWorker(source) {
  return {
    name: 'metaroom-pwa-worker',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.split('?')[0].endsWith('/sw.js')) return next();
        const { readFileSync } = await import('node:fs');
        res.setHeader('Content-Type', 'text/javascript');
        res.end(readFileSync(source));
      });
    },
    async generateBundle() {
      const { readFileSync } = await import('node:fs');
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync(source) });
    }
  };
}
