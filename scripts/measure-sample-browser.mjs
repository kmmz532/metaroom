// サンプルの本番ビルドをインストール済みのChromeで開き、起動時間と、場所ごとのフレーム時間・描画回数を測る。
//   npx vite build --config sample/vite.config.js
//   node scripts/measure-sample-browser.mjs [ビルドの場所（既定 dist-sample）] [1か所の秒数（既定 5）]
// 視点を一定の速さで1周させる。端末の負荷を抑えるため、アバターは読み込まず、1画面だけを開く。
// Chromeの場所は環境変数 CHROME で変更できる。
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { preview } from 'vite';

const outDir = resolve(process.argv[2] ?? 'dist-sample');
const seconds = Number(process.argv[3]) || 5;
const chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PLACES = ['garden', 'room', 'ai-test-room', 'code-lab', 'fambia-factory', 'night-hotel', 'which-shoji'];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const server = await preview({ configFile: false, build: { outDir }, preview: { host: 'localhost', port: 0 } });
const url = `http://localhost:${server.httpServer.address().port}/?debug&noavatar`;
const profile = await mkdtemp(join(tmpdir(), 'metaroom-measure-'));
const browser = spawn(chrome, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=960,540',
  '--no-first-run', '--mute-audio', 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });
let socket;
try {
  const endpoint = await new Promise((done, fail) => {
    let text = '';
    browser.once('error', fail);
    browser.once('exit', () => fail(new Error('Chromeが終了しました')));
    browser.stderr.on('data', (chunk) => {
      text += chunk;
      const found = /DevTools listening on (ws:\S+)/.exec(text);
      if (found) done(found[1]);
    });
  });
  const targets = await (await fetch(`http://${new URL(endpoint).host}/json`)).json();
  socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  const calls = new Map();
  const errors = [];
  let id = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.exceptionThrown')
      errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    calls.get(message.id)?.(message);
    calls.delete(message.id);
  };
  const send = (method, params = {}) => new Promise((done, fail) => {
    calls.set(++id, ({ result, error }) => (error ? fail(new Error(error.message)) : done(result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (fn, ...args) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const until = async (label, fn, ...args) => {
    for (let i = 0; i < 200; i++, await wait(100)) if (await evaluate(fn, ...args)) return;
    throw new Error(`${label} を待つ間に時間切れになりました\n${errors.join('\n')}`);
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url });
  await until('起動', () => Boolean(globalThis.metaroomSample?.player) &&
    Object.values(globalThis.metaroomSample.performance.data().places).some((place) => place.calls?.max > 0));
  const start = await evaluate(() => {
    const { renderer } = globalThis.metaroomSample;
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      ready: Math.round(performance.now()), gpu: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      loaded: Math.round(performance.getEntriesByType('resource').reduce((sum, entry) => sum + entry.encodedBodySize, 0) / 1024)
    };
  });
  console.log(`GPU: ${start.gpu}\n最初の描画（ローカル配信、確認間隔100 ms）: ${start.ready} ms / 読み込み ${start.loaded} kB\n`);
  console.log('| 場所 | フレーム | 間隔 p50/p95/最大 ms | CPU p50/p95/最大 ms | 描画 p50/p95 ms | GPU p50/p95 ms | 描画回数 p50/最大 | 三角形 p50/最大（千） | 画素比 |');
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  const details = [];
  for (const place of PLACES) {
    await evaluate((name) => {
      const { host } = globalThis.metaroomSample;
      const places = ['garden', 'room', 'ai-test-room', 'code-lab', 'fambia-factory', 'night-hotel', 'which-shoji'];
      const [menu] = host.hooks.applyFilters('menu:items', [{ icon: 'video' }]);
      menu.children()[places.indexOf(name)].run();
    }, place);
    await wait(2500); // 部屋の準備と画質の調整が落ち着くまで
    const data = await evaluate(async (ms) => {
      const app = globalThis.metaroomSample;
      const monitor = app.performance;
      const from = app.player.view.state.yaw;
      monitor.reset();
      await new Promise((done) => {
        const begin = performance.now();
        const turn = (now) => {
          const progress = (now - begin) / ms;
          app.player.view.setYaw(from + Math.PI * 2 * Math.min(1, progress));
          app.invalidate?.();
          if (progress < 1) requestAnimationFrame(turn);
          else done();
        };
        requestAnimationFrame(turn);
      });
      const result = monitor.data();
      return { places: result.places, plugins: result.plugins.slice(0, 5), pixelRatio: app.renderer.getPixelRatio(), hitches: result.hitches.length };
    }, seconds * 1000);
    for (const [name, p] of Object.entries(data.places)) {
      const cell = (s, ...keys) => (s ? keys.map((key) => s[key]).join(' / ') : '-');
      console.log(`| ${name} | ${p.frames} | ${cell(p.interval, 'p50', 'p95', 'max')} | ${cell(p.cpu, 'p50', 'p95', 'max')} | ${cell(p.render, 'p50', 'p95')} | ${cell(p.gpu, 'p50', 'p95')} | ${cell(p.calls, 'p50', 'max')} | ${Math.round(p.triangles.p50 / 1000)} / ${Math.round(p.triangles.max / 1000)} | ${data.pixelRatio} |`);
    }
    details.push(`${place}: ${data.plugins.map((p) => `${p.id} ${p.perFrame} ms`).join(', ')}`);
  }
  console.log(`\n処理の内訳（1フレームの平均、上位5件）\n${details.join('\n')}`);
  if (errors.length) {
    console.error(`\nページのエラー ${errors.length}件\n${errors.join('\n')}`);
    process.exitCode = 1;
  }
} finally {
  socket?.close();
  if (browser.exitCode === null) {
    const closed = new Promise((done) => browser.once('exit', done));
    browser.kill();
    await closed;
  }
  await server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch((error) => console.warn(error.message));
}
