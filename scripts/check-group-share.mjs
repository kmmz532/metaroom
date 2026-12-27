// 1つのChromeの中に参加者の画面を並べ、実際のPeerJSとWebRTCでつなぎ、共有する物が全員で一致することを確かめる。
//   npm run bundle:build
//   npm run share:check -- [人数（既定 8）] [ビルド先（既定 dist-bundle）]
// PeerJSの仲介（接続先の交換）はページの中で代行するため、外部のサーバーに依存しない。1台のPCでの検査で、回線の遅延は含まない。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { wait, withChrome } from './sample-browser.mjs';

const PEOPLE = Number(process.argv[2]) || 8, outDir = process.argv[3] ?? 'dist-bundle';
const world = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/lib/metaroom.min.css"><body>
<script>
  // PeerJSの仲介サーバーの代わり。同じChromeの画面どうしで、宛先付きの伝言を渡す
  const Native = WebSocket;
  WebSocket = class extends EventTarget {
    readyState = 0;
    constructor(url, ...rest) {
      if (!/peerjs/.test(url)) return new Native(url, ...rest);
      super();
      this.id = new URL(url).searchParams.get('id');
      this.channel = new BroadcastChannel('broker');
      this.channel.onmessage = ({ data }) => { if (data.dst === this.id) this.deliver(data); };
      setTimeout(() => { this.readyState = 1; this.onopen?.({}); this.deliver({ type: 'OPEN' }); });
    }
    deliver(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
    send(text) { const message = JSON.parse(text); if (message.dst) this.channel.postMessage({ ...message, src: this.id }); }
    close() { this.readyState = 3; this.channel.close(); this.onclose?.({}); }
  };
  WebSocket.OPEN = 1;
</script>
<script src="/lib/metaroom.min.js"></script><script>
  const app = Metaroom.createMetaroom({ title: 'share', plugins: { options: { multiplayer: { maxRemotes: ${PEOPLE - 1} } }, load: [{ id: 'share', setup(context) {
    context.objects.addFloor({ size: [20, 20] });
    class Counter extends Metaroom.EntityObject { static state = { count: 0, by: {} }; static actions = { press: { reach: Infinity } };
      press({ id }) { this.state.count++; this.state.by[id] = (this.state.by[id] ?? 0) + 1; } }
    class Cup extends Metaroom.EntityObject { components = { holdable: new Metaroom.Holdable() }; }
    context.entities.place('counter', new Counter(), { position: [0, 1, 0] });
    for (let i = 0; i < 3; i++) context.entities.place('cup' + i, new Cup(), { position: [i - 1, 0, 0] });
  } }] } });
  const player = Metaroom.createPlayer(app, { avatar: false });
  app.start();
  // 接続を行き来するデータの量
  globalThis.links = [];
  const NativeLink = RTCPeerConnection;
  RTCPeerConnection = class extends NativeLink { constructor(...args) { super(...args); links.push(this); } };
  globalThis.traffic = async () => {
    let sent = 0;
    for (const link of links) for (const item of (await link.getStats()).values()) if (item.type === 'data-channel') sent += item.bytesSent;
    return sent;
  };
</script>`;
const outer = `<!doctype html><style>body{margin:0}iframe{width:240px;height:180px;border:0}</style>${`<iframe src="/world"></iframe>`.repeat(PEOPLE + 1)}`;
const types = { js: 'text/javascript', css: 'text/css' };
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/' || path === '/world') return response.writeHead(200, { 'Content-Type': 'text/html' }).end(path === '/' ? outer : world);
  try {
    if (!/^\/lib\/[\w.-]+$/.test(path)) throw new Error(path);
    response.writeHead(200, { 'Content-Type': types[path.split('.').at(-1)] ?? 'application/octet-stream' }).end(await readFile(join(outDir, path.slice(5))));
  } catch { response.writeHead(404).end(); }
});
await new Promise((done) => server.listen(0, 'localhost', done));

try {
  await withChrome({ url: `http://localhost:${server.address().port}/`, timeout: 30000, size: [1000, 600] }, async ({ evaluate, until, errors }) => {
    // 画面の番号と、その中で動かす式
    const at = (index, code) => evaluate((i, source) => frames[i].eval(source), index, code);
    const everyone = (label, code) => until(label, (n, source) => Array.from({ length: n }, (_, i) => i).every((i) => { try { return frames[i].eval(source); } catch { return false; } }), PEOPLE, code);
    const all = (code) => evaluate((n, source) => Promise.all(Array.from({ length: n }, (_, i) => frames[i].eval(source))), PEOPLE, code);
    await until('画面の読み込み', (n) => frames.length > n && frames[n].document.querySelector('[data-host]'), PEOPLE);
    await everyone('起動', "app.host.plugins.has('multiplayer') && !app.isPreparing()");

    const began = Date.now();
    await at(0, "document.querySelector('[data-host]').click()");
    await until('部屋の作成', () => frames[0].document.querySelector('.multiplayer-row input').value);
    const code = await at(0, "document.querySelector('.multiplayer-row input').value");
    // 先に1人だけで操作し、途中参加の画面に届くことも確かめる
    await at(0, "app.entities.perform('counter', 'press')");
    for (let i = 1; i < PEOPLE; i++) await at(i, `document.querySelector('.multiplayer-row input').value = ${JSON.stringify(code)}; document.querySelector('[data-join]').click()`);
    await everyone('全員の参加', "app.entities.get('counter').state.count === 1 && app.host.plugins.get('multiplayer').isConnected()");
    const joined = Date.now() - began;

    // 上限を超えた1人には、満員であることを伝える
    await at(PEOPLE, `document.querySelector('.multiplayer-row input').value = ${JSON.stringify(code)}; document.querySelector('[data-join]').click()`);
    await until('満員の表示', (i) => frames[i].document.querySelector('[data-status]').textContent.match(/満員|full/), PEOPLE);

    // 全員が同時に押す。1回も失われない
    const PRESSES = 5;
    const pressed = Date.now();
    await all(`(async () => { for (let i = 0; i < ${PRESSES}; i++) await app.entities.perform('counter', 'press'); })()`);
    const total = 1 + PEOPLE * PRESSES;
    await everyone('回数の一致', `app.entities.get('counter').state.count === ${total}`);
    const agreed = Date.now() - pressed;
    const states = await all("JSON.stringify(app.entities.get('counter').state)");
    assert.equal(new Set(states).size, 1, `状態が一致しません\n${states.join('\n')}`);

    // 1つの物を全員が同時に持つ。持てるのは1人だけで、全員の画面で同じになる
    await all("app.entities.perform('cup0', 'pickUp')");
    const holder = "app.entities.get('cup0').components.holdable.state.heldBy";
    await everyone('持ち主の決定', holder);
    await wait(1000);
    const holders = await all(holder);
    assert.equal(new Set(holders).size, 1, `持ち主が一致しません: ${holders.join(', ')}`);

    // 持って動いている間の通信量
    const owner = (await all('app.entities.selfId')).indexOf(holders[0]);
    const before = await all('traffic()');
    await at(owner, "globalThis.walk = setInterval(() => { player.group.position.x = Math.sin(performance.now() / 500); app.invalidate(); }, 16)");
    const SECONDS = 5;
    await wait(SECONDS * 1000);
    const after = await all('traffic()');
    await at(owner, 'clearInterval(walk)');
    const rate = after.map((value, i) => (value - before[i]) / SECONDS / 1000);

    // 1人が退出しても、残りは続けられる
    await evaluate((i) => frames[i].location.replace('about:blank'), PEOPLE - 1);
    await at(1, "app.entities.perform('counter', 'press')");
    await until('退出後の操作', (n, want) => Array.from({ length: n - 1 }, (_, i) => i).every((i) => frames[i].eval("app.entities.get('counter').state.count") === want), PEOPLE, total + 1);
    assert.deepEqual(errors, []);
    console.log(`${PEOPLE}人: 合格（全員の参加 ${joined} ms、同時に${PEOPLE * PRESSES}回の操作が全員で一致するまで ${agreed} ms、送信 Host ${rate[0].toFixed(1)} kB/s・参加者 最大 ${Math.max(...rate.slice(1)).toFixed(1)} kB/s）`);
  });
} finally {
  server.close();
}
