// サンプルの本番ビルドをインストール済みのChromeで開き、起動時間と、場所ごとのフレーム時間・描画回数を測る。
//   npx vite build --config sample/vite.config.js
//   node scripts/measure-sample-browser.mjs [ビルドの場所（既定 dist-sample）] [1か所の秒数（既定 5）] [引数]
//     --places=garden,fountain  測る場所。fountain は庭の噴水の前（既定は PLACES のすべて）
//     --avatar                  自分のアバターを読み込んで表示する（AIテストルームでは、案内役も表示される）
//     --guests=7                自分の周りを歩く参加者を表示する（1〜7人。--avatar も有効になる）。通信は simulated-peer.js で再現し、外部へは接続しない
//     --shots=フォルダー        場所ごとに、測った後の画面を PNG で保存する
// 視点を一定の速さで1周させる。端末の負荷を抑えるため、既定ではアバターを読み込まず、1画面だけを開く。
// Chromeの場所は環境変数 CHROME で変更できる。
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { PROTOCOL_VERSION } from '../src/multiplayer/state-codec.js';
import { ROOMS, wait, withSample } from './sample-browser.mjs';

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { avatar: { type: 'boolean', default: false }, guests: { type: 'string', default: '0' }, places: { type: 'string' }, shots: { type: 'string' } }
});
const guests = Number(options.guests);
if (!Number.isInteger(guests) || guests < 0 || guests > 7) throw new Error('--guests は0〜7で指定してください');
const showAvatar = options.avatar || guests > 0;
const outDir = resolve(positionals[0] ?? 'dist-sample');
const seconds = Number(positionals[1]) || 5;
const PLACES = ['garden', 'fountain', ...ROOMS.slice(1)];
const places = options.places?.split(',') ?? PLACES;
for (const place of places) if (!PLACES.includes(place)) throw new Error(`場所がありません: ${place}（${PLACES.join('、')}）`);
if (options.shots) await mkdir(options.shots, { recursive: true });

// 参加者を再現するときは、PeerJS（ビルドでは bundler-*.js）の代わりを返す
const simulatedPeer = {
  name: 'simulated-peer',
  configurePreviewServer({ middlewares }) {
    middlewares.use(async (request, response, next) => {
      if (!/\/assets\/bundler-[\w-]+\.js$/.test(request.url)) return next();
      response.setHeader('Content-Type', 'text/javascript');
      response.end(await readFile(new URL('./simulated-peer.js', import.meta.url)));
    });
  }
};
await withSample({ outDir, query: `debug${showAvatar ? '' : '&noavatar'}`, plugins: guests ? [simulatedPeer] : [] }, async ({ send, evaluate, until, goTo, errors }) => {
  // 操作可能: シェーダーの準備が終わり、移動の入力を受け付ける時点
  const startup = async () => {
    await until('操作可能', () => Boolean(globalThis.metaroomSample?.player) && !globalThis.metaroomSample.isPreparing());
    return evaluate(() => {
      const [page] = performance.getEntriesByType('navigation');
      return `HTML取得 ${Math.round(page.responseEnd)} / スクリプト実行の終了 ${Math.round(page.domContentLoadedEventEnd)} / 操作可能 ${Math.round(performance.now())}`;
    });
  };
  const first = await startup();
  const start = await evaluate(() => {
    const { renderer } = globalThis.metaroomSample;
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      gpu: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      loaded: Math.round(performance.getEntriesByType('resource').reduce((sum, entry) => sum + entry.encodedBodySize, 0) / 1024)
    };
  });
  console.log(`GPU: ${start.gpu}\n読み込み ${start.loaded} kB`);
  await evaluate(() => { globalThis.metaroomSample = null; location.reload(); });
  console.log(`起動（ローカル配信、確認間隔100 ms、単位ms）\n初回: ${first}\n再読込: ${await startup()}\n`);
  console.log('| 場所 | フレーム | 間隔 p50/p95/最大 ms | CPU p50/p95/最大 ms | 描画 p50/p95 ms | GPU p50/p95 ms | 描画回数 p50/最大 | 三角形 p50/最大（千） | 画素比 |');
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  const details = [];
  if (showAvatar) await until('アバターの読み込み', () => {
    const { avatar } = globalThis.metaroomSample.player;
    return Boolean(avatar.vrm) && !avatar.isLoading();
  });
  if (guests) {
    await evaluate(() => document.querySelector('[data-host]').click());
    await until('通信の準備', () => globalThis.simulatedPeer?.open === true);
    await evaluate((count, protocol) => {
      const { player, host } = globalThis.metaroomSample;
      host.hooks.on('multiplayer:remotes', (list) => {
        globalThis.readyGuests = list.filter(({ rightHand }) => rightHand).length;
      });
      const models = ['pixel', 'voxel', 'kernel', 'shell'].filter((id) => player.avatar.defaultAvatars.has(id));
      const center = () => {
        const { x, y, z } = player.group.position;
        return { x, y, z, room: player.rooms.currentId() };
      };
      globalThis.simulatedPeer.addGuests(count, { protocol, center, models });
    }, guests, PROTOCOL_VERSION);
    await until('参加者のアバターの表示', (count) => globalThis.readyGuests === count, guests);
  }
  for (const place of places) {
    await goTo(place === 'fountain' ? 'garden' : place);
    if (place === 'fountain') {
      await wait(1000);
      await evaluate(() => {
        const { player, scene } = globalThis.metaroomSample;
        let water;
        scene.traverse((object) => {
          if (/Water/.test(object.material?.name)) water = object;
        });
        if (!water) throw new Error('映り込む水面がありません');
        const { x, z } = water.getWorldPosition(player.group.position.clone());
        player.group.position.set(x, 0, z + 2.6);
        player.view.setYaw(Math.PI);
      });
    }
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
    if (options.shots) {
      // 画面の部品を除き、3Dの場面だけを保存する
      await evaluate(() => {
        const style = document.createElement('style');
        style.textContent = 'body * { visibility: hidden !important } canvas { visibility: visible !important }';
        document.head.append(style);
        globalThis.measureStyle = style;
      });
      const { data: image } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(options.shots, `${place}.png`), Buffer.from(image, 'base64'));
      await evaluate(() => globalThis.measureStyle.remove());
    }
    for (const [name, p] of Object.entries(data.places)) {
      const cell = (s, ...keys) => (s ? keys.map((key) => s[key]).join(' / ') : '-');
      console.log(`| ${place === name ? place : `${place}（${name}）`} | ${p.frames} | ${cell(p.interval, 'p50', 'p95', 'max')} | ${cell(p.cpu, 'p50', 'p95', 'max')} | ${cell(p.render, 'p50', 'p95')} | ${cell(p.gpu, 'p50', 'p95')} | ${cell(p.calls, 'p50', 'max')} | ${Math.round(p.triangles.p50 / 1000)} / ${Math.round(p.triangles.max / 1000)} | ${data.pixelRatio} |`);
    }
    details.push(`${place}: ${data.plugins.map((p) => `${p.id} ${p.perFrame} ms`).join(', ')}`);
  }
  console.log(`\n処理の内訳（1フレームの平均、上位5件）\n${details.join('\n')}`);
  if (errors.length) {
    console.error(`\nページのエラー ${errors.length}件\n${errors.join('\n')}`);
    process.exitCode = 1;
  }
});
