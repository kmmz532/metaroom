// Vite の設定（vite.config.js）で使用する。ブラウザーでは読み込まない
import { readFileSync } from 'node:fs';

// Vite のプラグイン。開発中は /sw.js を返し、ビルドでは sw.js を出力する
export function servePwaWorker(source) {
  return {
    name: 'metaroom-pwa-worker',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.split('?')[0].endsWith('/sw.js')) return next();
        res.setHeader('Content-Type', 'text/javascript');
        res.end(readFileSync(source));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync(source) });
    }
  };
}
