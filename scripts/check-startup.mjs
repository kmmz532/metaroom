// サンプルを開いてから操作できるまでの、転送量・時間・画面の停止を測り、上限を超えたら失敗にする。
//   npm run sample:build
//   npm run sample:startup -- [ビルド先（既定 dist-sample）]
// 回線は 20 Mbps・遅延 50 ms を再現し、配信時と同じくgzipで送る。毎回キャッシュのない状態で3回開き、中央値を使う。
// 転送量は環境で変わらないため、余裕を小さくする。時間は環境で変わるため、GPUのないCIでは STARTUP_TIME_SCALE で上限を緩める。
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { withSample } from './sample-browser.mjs';

const RUNS = 3;
const LIMITS = {
  transfer: 1800, // kB。操作できるまでに受け取る量
  requests: 45,
  ready: 3000, // ms。操作できるまで
  longest: 1200 // ms。画面が続けて止まる時間の最大
};
const scale = Number(process.env.STARTUP_TIME_SCALE) || 1;
const limits = { ...LIMITS, ready: LIMITS.ready * scale, longest: LIMITS.longest * scale };
const LABELS = { transfer: '転送量 kB', requests: '取得数', ready: '操作できるまで ms', longest: '最も長い停止 ms' };

const outDir = resolve(process.argv[2] ?? 'dist-sample');
const packed = new Map();
const compressed = {
  name: 'compressed',
  configurePreviewServer({ middlewares }) {
    middlewares.use(async (request, response, next) => {
      const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/\/$/, '/index.html');
      const type = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', vrm: 'application/octet-stream', wasm: 'application/wasm', svg: 'image/svg+xml' }[path.split('.').at(-1)];
      if (!type) return next();
      try {
        if (!packed.has(path)) packed.set(path, gzipSync(await readFile(join(outDir, path))));
      } catch { return next(); }
      response.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'gzip', 'Content-Length': packed.get(path).length });
      response.end(packed.get(path));
    });
  }
};

const results = [];
await withSample({ outDir, query: 'debug', plugins: [compressed], timeout: 60000 * scale }, async ({ send, evaluate, until, errors }) => {
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Network.setBypassServiceWorker', { bypass: true });
  await send('Network.emulateNetworkConditions', { offline: false, latency: 50, downloadThroughput: 20e6 / 8, uploadThroughput: 10e6 / 8 });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    globalThis.startup = { tasks: [], ready: 0 };
    new PerformanceObserver((list) => { for (const { startTime, duration } of list.getEntries()) startup.tasks.push([startTime, duration]); }).observe({ type: 'longtask', buffered: true });
    const poll = () => {
      const app = globalThis.metaroomSample;
      if (app?.player && !app.isPreparing()) startup.ready = performance.now(); else setTimeout(poll, 10);
    };
    poll();` });
  for (let run = 0; run < RUNS; run++) {
    await evaluate(() => { globalThis.metaroomSample = null; globalThis.startup = null; setTimeout(() => location.reload()); }); // 返事を返してから再読み込みする
    await until('操作できる状態', () => globalThis.startup?.ready > 0);
    results.push(await evaluate(() => {
      const { ready, tasks } = globalThis.startup;
      const loaded = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')].filter((entry) => entry.responseEnd <= ready && entry.encodedBodySize);
      return {
        transfer: Math.round(loaded.reduce((sum, entry) => sum + entry.encodedBodySize, 0) / 1000),
        requests: loaded.length, ready: Math.round(ready),
        longest: Math.round(Math.max(0, ...tasks.filter(([start]) => start < ready).map(([, duration]) => duration))),
        largest: loaded.sort((a, b) => b.encodedBodySize - a.encodedBodySize).slice(0, 8).map((entry) => `${Math.round(entry.encodedBodySize / 1000)} kB ${new URL(entry.name).pathname}`)
      };
    }));
  }
  if (errors.length) throw new Error(`ページのエラー\n${errors.join('\n')}`);
});

const median = (key) => results.map((result) => result[key]).sort((a, b) => a - b)[Math.floor(RUNS / 2)];
console.log('| 項目 | 中央値 | 上限 | 各回 |\n| --- | --- | --- | --- |');
let over = false;
for (const [key, label] of Object.entries(LABELS)) {
  const value = median(key), exceeded = value > limits[key];
  over ||= exceeded;
  console.log(`| ${label} | ${value}${exceeded ? '（超過）' : ''} | ${limits[key]} | ${results.map((result) => result[key]).join(' / ')} |`);
}
console.log(`\n大きいもの\n${results.at(-1).largest.join('\n')}`);
if (over) {
  console.error('\n起動の上限を超えました。増えた理由を確かめ、起動に不要なものは後から読み込んでください');
  process.exitCode = 1;
}
