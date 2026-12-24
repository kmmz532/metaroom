// examples/script-tag を file:// で開き（ダブルクリックと同じ）、起動・操作・2画面の共有を確かめる。
// 配布ファイルは dist-bundle のものを使い、PeerJS の仲介はこのスクリプトが代行するため、外部のサーバーに依存しない。
// 先に npm run bundle:build を実行する
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.METAROOM_PLAYWRIGHT_MODULE ?? 'playwright');
const exampleUrl = pathToFileURL(resolve('examples/script-tag/index.html')).href;
const TIMEOUT = Number(process.env.METAROOM_TIMEOUT ?? 60_000); // software WebGL is slow
const errors = [];
const browser = await chromium.launch({
  ...(process.env.METAROOM_CHROME_PATH ? { executablePath: process.env.METAROOM_CHROME_PATH } : { channel: 'chrome' }),
  args: process.env.METAROOM_CHROME_ARGS?.split(' ') ?? []
});
try {
  const context = await browser.newContext({ viewport: { width: 640, height: 400 }, locale: 'ja-JP' });
  await context.route('https://kmmz.jp/metaroom/**', (route) => {
    const name = new URL(route.request().url()).pathname.replace('/metaroom/', '');
    const path = [join('dist-bundle', name), join('sample', name)].find((file) => existsSync(file));
    return path ? route.fulfill({ path, headers: { 'access-control-allow-origin': '*' } }) : route.abort();
  });
  const peers = new Map();
  await context.routeWebSocket(/peerjs/, (socket) => {
    const id = new URL(socket.url()).searchParams.get('id');
    peers.set(id, socket);
    socket.onMessage((text) => {
      const message = JSON.parse(text);
      if (message.dst) peers.get(message.dst)?.send(JSON.stringify({ ...message, src: id }));
    });
    socket.send(JSON.stringify({ type: 'OPEN' }));
  });

  const open = async () => {
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(exampleUrl);
    await page.waitForFunction(() => app.host.plugins.has('cafe') && !app.isPreparing(), undefined, { timeout: TIMEOUT });
    await page.evaluate(() => app.frame.setTopBarMode('always'));
    return page;
  };
  const lampOn = (page, on) => page.waitForFunction((want) => app.entities.get('cafe.lamp').state.on === want, on, { timeout: TIMEOUT });

  // 起動と操作。案内のボタンは HTML に書いていない
  const host = await open();
  assert.equal(await host.evaluate(() => location.protocol), 'file:');
  const prompt = host.locator('#btn-action');
  await prompt.waitFor({ state: 'visible', timeout: TIMEOUT });
  assert.match(await prompt.innerText(), /切り替える\s*ランプ/);
  await prompt.click();
  await lampOn(host, false);
  await host.locator('.waiting-notice').waitFor({ state: 'hidden', timeout: TIMEOUT });

  // 1つの物に操作が複数あれば、並べて案内する。Q で選び、右クリックの操作か、行を押して実行する
  await host.evaluate(() => {
    class Counter extends Metaroom.EntityObject {
      static state = { count: 0 };
      static actions = { order: { label: '注文する' }, reset: { label: '0に戻す' } };
      order() { this.state.count++; }
      reset() { this.state.count = 0; }
    }
    globalThis.counter = new Counter();
    globalThis.removeCounter = app.entities.place('test.counter', counter, { position: [0, 1, -0.6], label: '注文カウンター' });
  });
  const rows = host.locator('.action-choice');
  const selected = host.locator('.action-choice[aria-current]');
  const count = (n) => host.waitForFunction((want) => counter.state.count === want, n, { timeout: TIMEOUT });
  await rows.nth(1).waitFor({ state: 'visible', timeout: TIMEOUT });
  assert.equal(await prompt.isVisible(), false);
  assert.match(await selected.innerText(), /注文する/);
  const last = await rows.nth(1).boundingBox();
  assert.ok(last.y + last.height <= 400, `the last choice must stay on screen: ${JSON.stringify(last)}`);
  if (process.env.METAROOM_SCREENSHOT) await host.screenshot({ path: process.env.METAROOM_SCREENSHOT });
  await rows.nth(0).click();
  await count(1);
  await host.keyboard.press('KeyQ');
  await host.waitForFunction(() => document.querySelector('.action-choice[aria-current]')?.textContent.includes('0に戻す'), undefined, { timeout: TIMEOUT });
  await host.evaluate(() => app.controls.run('interact'));
  await count(0);
  await host.evaluate(() => removeCounter());
  await prompt.waitFor({ state: 'visible', timeout: TIMEOUT });

  // 当たり判定は見た目の形に合う。外側を囲む四角なら手前の面で止まる位置を、歩いて通り抜ける
  await host.evaluate(async () => {
    await app.loadPlugin({ id: 'probe', setup(context) { globalThis.player = context.player; } });
    globalThis.slanted = app.addBox({ size: [2.4, 1, 0.2], position: [-2, 0.5, -1.5], rotationY: -Math.PI / 4 });
  });
  const walkNorth = async (label, x, reached) => {
    await host.evaluate((from) => {
      player.group.position.set(from, 0, 0.5);
      player.group.rotation.y = Math.PI;
      player.view.setYaw(Math.PI);
    }, x);
    await host.keyboard.down('KeyW');
    try {
      await host.waitForFunction(reached, undefined, { timeout: TIMEOUT });
    } catch (error) {
      assert.fail(`${label}: ${error.message} ${JSON.stringify(await host.evaluate(() => player.group.position))}`);
    } finally { await host.keyboard.up('KeyW'); }
  };
  await walkNorth('past the round table', 0.5, () => player.group.position.z < -2.6);
  // 斜めの壁の手前側の空き。四角なら z = -0.3 付近で止まる
  await walkNorth('into the corner of the slanted wall', -2.5, () => player.group.position.z < -1);
  await host.evaluate(() => { slanted.dispose(); player.group.position.set(0, 0, 0.5); });

  // 描画先は id で選べる。別の要素の中に置いても画面全体に広がる
  const custom = await context.newPage();
  custom.on('pageerror', (error) => errors.push(error.message));
  await custom.route('https://world.test/**', (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name === 'cafe.js') return route.fulfill({ path: 'examples/script-tag/cafe.js' });
    return name ? route.abort() : route.fulfill({
      contentType: 'text/html',
      body: readFileSync('examples/script-tag/index.html', 'utf8')
        .replace('<div id="canvas-container"></div>', '<main><div id="my-room"></div></main>')
        .replace('createMetaroom({ ', "createMetaroom({ container: 'my-room', ")
    });
  });
  await custom.goto('https://world.test/');
  const canvas = await custom.locator('#my-room > canvas').boundingBox({ timeout: TIMEOUT });
  assert.deepEqual(canvas, { x: 0, y: 0, width: 640, height: 400 });
  assert.equal(await custom.locator('#canvas-container').count(), 0);
  await custom.close();

  // <head> の中からも起動できる。続きの HTML と <body> の属性はそのまま残る
  const head = await context.newPage();
  head.on('pageerror', (error) => errors.push(error.message));
  await head.route('https://head.test/**', (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name === 'world.js') return route.fulfill({ contentType: 'text/javascript; charset=utf-8',
      body: "const app = Metaroom.createMetaroom({ title: 'Head' }); app.addFloor(); Metaroom.createPlayer(app); app.start();" });
    return name ? route.fulfill({ status: 204 }) : route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="ja"><head><meta charset="utf-8">
        <link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
        <script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
        <script src="world.js"></script>
        <style>#note { color: rgb(1, 2, 3); }</style></head>
        <body class="mine" data-page="1"><div id="canvas-container"></div><p id="note">説明</p></body></html>`
    });
  });
  await head.goto('https://head.test/');
  await head.waitForFunction(() => app.host && !app.isPreparing(), undefined, { timeout: TIMEOUT });
  assert.deepEqual(await head.evaluate(() => ({
    bodies: document.querySelectorAll('body').length, mine: document.body.classList.contains('mine'), page: document.body.dataset.page,
    note: getComputedStyle(document.querySelector('body > #note')).color, title: document.title,
    canvases: document.querySelectorAll('.metaroom-canvas > canvas').length, buttons: document.querySelectorAll('#btn-action').length,
    size: [...document.querySelectorAll('.metaroom-canvas > canvas')].map((c) => [c.clientWidth, c.clientHeight].join())
  })), { bodies: 1, mine: true, page: '1', note: 'rgb(1, 2, 3)', title: 'Head', canvases: 1, buttons: 1, size: ['640,400'] });
  await head.close();

  // 素材を取得できない部屋（404・応答なし・組み立ての例外）へ移っても、移動と操作が続く。音は残りの音だけが鳴る
  const broken = await context.newPage();
  const warnings = [];
  broken.on('pageerror', (error) => errors.push(error.message));
  broken.on('console', (message) => { if (message.type() === 'warning') warnings.push(message.text()); });
  await broken.addInitScript(() => {
    globalThis.playing = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) { if (this.buffer?.duration > 0.05) playing++; return start.apply(this, args); };
  });
  const silence = Buffer.alloc(44 + 1600); // 0.1秒の無音のWAV
  silence.write('RIFF', 0); silence.writeUInt32LE(silence.length - 8, 4); silence.write('WAVEfmt ', 8);
  silence.writeUInt32LE(16, 16); silence.writeUInt16LE(1, 20); silence.writeUInt16LE(1, 22); silence.writeUInt32LE(8000, 24);
  silence.writeUInt32LE(16000, 28); silence.writeUInt16LE(2, 32); silence.writeUInt16LE(16, 34); silence.write('data', 36); silence.writeUInt32LE(1600, 40);
  await broken.route('https://broken.test/**', (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name === 'silent.png') return; // 応答しない
    if (name === 'offline.mp3') return route.abort();
    if (name === 'garbage.mp3') return route.fulfill({ body: 'not audio' });
    if (name === 'fine.wav') return route.fulfill({ body: silence, contentType: 'audio/wav' });
    if (name) return route.fulfill({ status: 404 });
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css"><body>
        <script src="https://kmmz.jp/metaroom/metaroom.min.js"></script><script>
        const app = Metaroom.createMetaroom();
        app.addFloor({ size: [20, 20] });
        const image = (url) => new Promise((done, fail) => Object.assign(new Image(), { onload: done, onerror: () => fail(new Error(url)), src: url }));
        const bounds = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
        const room = (id, extra) => app.host.registries.register('room', id, { bounds, group: app.scene.clone(false), ...extra });
        room('hall', {});
        room('missing', { prepare: () => image('missing.png') });
        room('silent', { prepare: () => image('silent.png') });
        room('unbuilt', { build() { throw new Error('unbuilt'); } });
        const player = Metaroom.createPlayer(app);
        const ids = ['missing', 'silent', 'unbuilt'];
        app.host.use(Metaroom.portalPlugin({ portals: ids.map((id, i) => ({ id, rooms: ['hall', id], anchor: [(i - 1) * 3, 1, 4], teleport: true, destination: () => ({ x: 0, z: 0 }) })) }));
        class Bell extends Metaroom.EntityObject { static state = { rung: 0 }; static actions = { ring: { label: '鳴らす' } }; ring() { this.state.rung++; } }
        app.entities.place('bell', new Bell(), { position: [0, 1, -1], label: 'ベル' });
        app.start();
      </script>`
    });
  });
  await broken.goto('https://broken.test/');
  await broken.waitForFunction(() => app.host.plugins.has('portal') && !app.isPreparing(), undefined, { timeout: TIMEOUT });
  await broken.mouse.click(300, 200);
  await broken.evaluate(() => {
    const audio = app.host.plugins.get('audio');
    for (const name of ['gone.mp3', 'offline.mp3', 'garbage.mp3', 'audio/misspelled']) audio.playSfx(name);
    audio.playLoop('gone.mp3');
  });
  let rung = 0;
  for (const id of ['missing', 'silent', 'unbuilt']) for (const to of [id, 'hall']) {
    assert.equal(await broken.evaluate((portal) => { player.group.position.set((ids.indexOf(portal) - 1) * 3, 0, 4); return app.host.plugins.get('portal').use(portal); }, id), true, id);
    await broken.waitForFunction((want) => { const portal = app.host.plugins.get('portal'); return portal.room() === want && !portal.isUsing(); }, to, { timeout: TIMEOUT });
    await broken.waitForFunction(() => /鳴らす/.test(document.querySelector('#btn-action')?.innerText), undefined, { timeout: TIMEOUT });
    await broken.keyboard.press('KeyE');
    await broken.waitForFunction((want) => app.entities.get('bell').state.rung === want, ++rung, { timeout: TIMEOUT });
  }
  await broken.locator('.waiting-notice').waitFor({ state: 'hidden', timeout: TIMEOUT });
  await broken.evaluate(() => { globalThis.playing = 0; });
  await broken.waitForFunction(() => { app.host.plugins.get('audio').playSfx('fine.wav'); return playing > 0; }, undefined, { timeout: TIMEOUT, polling: 500 });
  for (const part of ['gone.mp3 を使用できません', 'offline.mp3 を使用できません', 'garbage.mp3 を使用できません', 'audio/misspelled がありません', 'Room preparation failed', 'Room build failed'])
    assert.equal(warnings.filter((text) => text.includes(part)).length, 1, `${part}\n${warnings.join('\n')}`);
  await broken.close();

  // 部屋を作り、招待コードで参加する。途中参加の状態と、参加側からの操作が共有される
  const guest = await open();
  await host.locator('#btn-multiplayer').click();
  await host.locator('[data-host]').click();
  await host.waitForFunction(() => document.querySelector('.multiplayer-row input').value, undefined, { timeout: TIMEOUT });
  const code = await host.locator('.multiplayer-row input').first().inputValue();
  await guest.locator('#btn-multiplayer').click();
  await guest.locator('.multiplayer-row input').first().fill(code);
  await guest.locator('[data-join]').click();
  await lampOn(guest, false);
  await guest.evaluate(() => app.entities.perform('cafe.lamp', 'toggle'));
  await lampOn(guest, true);
  await lampOn(host, true);
  assert.deepEqual(errors, []);
  console.log('script-tag example: file:// start, interaction, join and shared state verified');
} catch (error) {
  console.error('page errors:', errors);
  throw error;
} finally {
  await browser.close();
}
