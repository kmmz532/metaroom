// サンプルの本番ビルドで、通信できないときと、公開中のビルドが入れ替わったときも、進行不能にならないことを確かめる（受入シナリオA11）。
//   npm run sample:build
//   npm run sample:offline -- [ビルド先（既定 dist-sample）]
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { ROOMS, withChrome } from './sample-browser.mjs';

const outDir = process.argv[2] ?? 'dist-sample';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm' };
let mode = 'online'; // online / offline（応答しない） / replaced（まだ取得していない古いファイルは404になる）
const known = new Set(), missing = new Set();
const server = createServer(async (request, response) => {
  if (mode === 'offline') return request.socket.destroy();
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname)).replace(/^[\\/]+/, '') || 'index.html';
  try {
    if (path.startsWith('..') || (mode === 'replaced' && !known.has(path) && missing.add(path))) throw new Error(path);
    const body = await readFile(join(outDir, path));
    known.add(path);
    response.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
  } catch { response.writeHead(404).end(); }
});
await new Promise((done) => server.listen(0, 'localhost', done));
const url = `http://localhost:${server.address().port}/?debug&noavatar`;

const started = () => Boolean(globalThis.metaroomSample?.player) && !globalThis.metaroomSample.isPreparing();
const goTo = (index) => { globalThis.metaroomSample.host.hooks.applyFilters('menu:items', [{ icon: 'video' }])[0].children()[index].run(); };
const roomIs = (name) => Boolean(globalThis.metaroomSample.player.rooms.currentId()?.startsWith(name));
const options = { url: 'about:blank', timeout: 60000, size: [320, 180] };

try {
  // ---- 一度開いた後は、通信できなくても起動し、場所を移れる ----
  await withChrome(options, async ({ send, evaluate, until, errors }) => {
    await send('Page.navigate', { url });
    await until('起動', started);
    await until('オフライン用の保存', async () => Boolean((await navigator.serviceWorker.ready).active?.state === 'activated' && navigator.serviceWorker.controller));
    mode = 'offline';
    server.closeAllConnections();
    await send('Page.navigate', { url: 'about:blank' });
    errors.length = 0;
    await send('Page.navigate', { url });
    await until('通信のない起動', started);
    for (const room of ['code-lab', 'fambia-factory']) {
      await evaluate(goTo, ROOMS.indexOf(room));
      await until(`通信のない ${room} への移動`, roomIs, room);
    }
    console.log('通信なし: 合格');
  });

  // ---- 保存のない画面を開いている間に公開が入れ替わり、古いファイルが消えた場合。画像や音が欠けても、場所を移って続けられる ----
  mode = 'online';
  known.clear();
  await withChrome(options, async ({ send, evaluate, until }) => {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete Navigator.prototype.serviceWorker' });
    await send('Page.navigate', { url });
    await until('起動', started);
    mode = 'replaced';
    for (const room of ROOMS.slice(1)) {
      await evaluate(goTo, ROOMS.indexOf(room));
      await until(`公開が入れ替わった後の ${room} への移動`, roomIs, room);
    }
    // ポータルの絵は、視界に入ったときに読み込む。庭園へ戻って見回し、消えたファイルを要求させる
    await evaluate(goTo, ROOMS.indexOf('garden'));
    await until('庭園へ戻る', roomIs, 'garden');
    for (let turn = 0; turn < 8 && !missing.size; turn += 1) {
      await evaluate((yaw) => globalThis.metaroomSample.player.view.setYaw(yaw), turn * Math.PI / 4);
      await new Promise((done) => setTimeout(done, 1000));
    }
    if (!missing.size) throw new Error('消えたファイルの要求がなく、入れ替えの検査になっていません');
    const from = await evaluate(() => { const { x, z } = globalThis.metaroomSample.player.group.position; return [x, z]; });
    await evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true })));
    await until('入れ替えの後の歩行', ([x, z]) => { const { position } = globalThis.metaroomSample.player.group; return Math.hypot(position.x - x, position.z - z) > 0.3; }, from);
    console.log(`公開の入れ替え: 合格（取得できないファイル ${missing.size}件）`);
  });
} finally {
  server.closeAllConnections();
  server.close();
}
