// examples/script-tag を file:// で開き（ダブルクリックと同じ）、起動・操作・2画面の共有を確かめる。
// 配布ファイルは dist-bundle のものを使い、PeerJS の仲介はこのスクリプトが代行するため、外部のサーバーに依存しない。
// 先に npm run bundle:build を実行する
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.METAROOM_PLAYWRIGHT_MODULE ?? 'playwright');
const exampleUrl = pathToFileURL(resolve('examples/script-tag/index.html')).href;
const TIMEOUT = 60_000; // software WebGL is slow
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
  if (process.env.METAROOM_SCREENSHOT) await guest.screenshot({ path: process.env.METAROOM_SCREENSHOT });
  console.log('script-tag example: file:// start, interaction, join and shared state verified');
} finally {
  await browser.close();
}
