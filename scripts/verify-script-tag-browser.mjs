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
} finally {
  await browser.close();
}
