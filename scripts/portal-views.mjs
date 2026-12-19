// Takes the pictures shown in the portals and stores them as assets (sample/portal-views.js lists them).
//   npm run portal:views             all of them, except those of other worlds
//   npm run portal:views -- garden   the ones whose name contains a word
// Needs Chrome or Edge; set CHROME_PATH when it is not found.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { PORTAL_VIEWS } from '../sample/portal-views.js';

const SIZE = { width: 384, height: 733 }, QUALITY = 78;
const sample = fileURLToPath(new URL('../sample/', import.meta.url));
const wait = ms => new Promise(done => setTimeout(done, ms));

const words = process.argv.slice(2);
const wanted = Object.entries(PORTAL_VIEWS).filter(([name, view]) => words.length ? words.some(word => name.includes(word)) : !view.url);
if (!wanted.length) throw new Error('No view matches. Known views: ' + Object.keys(PORTAL_VIEWS).join(', '));

const { PROGRAMFILES = '', LOCALAPPDATA = '' } = process.env, x86 = process.env['PROGRAMFILES(X86)'] ?? '';
const browser = [process.env.CHROME_PATH,
  ...[PROGRAMFILES, x86, LOCALAPPDATA].map(dir => join(dir, 'Google/Chrome/Application/chrome.exe')),
  ...[PROGRAMFILES, x86].map(dir => join(dir, 'Microsoft/Edge/Application/msedge.exe')),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].find(path => path && existsSync(path));
if (!browser) throw new Error('Chrome was not found. Set CHROME_PATH.');

const profile = mkdtempSync(join(tmpdir(), 'portal-views-'));
let server, chrome;
try {
  server = await createServer({ configFile: join(sample, 'vite.config.js'), logLevel: 'error', server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } });
  await server.listen();
  chrome = spawn(browser, ['--headless=new', '--user-data-dir=' + profile, '--remote-debugging-port=0', '--no-first-run', '--mute-audio', '--lang=ja', '--accept-lang=ja', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const endpoint = await new Promise((found, fail) => {
    let log = '';
    const timer = setTimeout(() => fail(new Error('The browser did not start.')), 20000);
    chrome.once('error', fail);
    chrome.stderr.on('data', chunk => {
      log += chunk;
      const port = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(log)?.[1];
      if (port) { clearTimeout(timer); found('http://127.0.0.1:' + port); }
    });
  });
  for (const [name, view] of wanted) {
    const picture = await capture(endpoint, view, `http://127.0.0.1:${server.httpServer.address().port}/?debug=1&noavatar=1`);
    const [folder, ...file] = name.split('/');
    const path = join(sample, 'rooms', folder, 'assets', file.join('/') + '.webp');
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, picture);
    console.log(`${name}: ${(picture.length / 1024).toFixed(1)} KB`);
  }
} finally {
  if (chrome && chrome.exitCode === null) { const closed = new Promise(done => chrome.once('exit', done)); chrome.kill(); await closed; }
  await server?.close();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* The browser may still hold a file of its temporary profile. */ }
}

// Each view opens in a tab of its own, so that nothing carries over.
async function capture(endpoint, view, app) {
  const tab = await (await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' })).json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((open, fail) => { socket.onopen = open; socket.onerror = fail; });
  const replies = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => { const { id: to, result, error } = JSON.parse(data); if (to) { replies.get(to)(error ?? result); replies.delete(to); } };
  const send = (method, params = {}) => new Promise(reply => { replies.set(++id, reply); socket.send(JSON.stringify({ id, method, params })); });
  const run = async (fn, ...args) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  async function until(fn, message) {
    for (let i = 0; i < 80; i++) { if (await run(fn)) return; await wait(500); }
    throw new Error(message);
  }
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { ...SIZE, deviceScaleFactor: 1, mobile: false });
  // Always noon, whatever the time of day.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'Date.prototype.getHours=()=>12;Date.prototype.getMinutes=()=>0;' });
  await send('Page.navigate', { url: view.url ?? app });
  if (view.url) {
    await until(() => Boolean([...document.querySelectorAll('button')].find(button => /視点|View/i.test(button.textContent))), view.url + ' did not open.');
    await wait(6000);
    await run(() => [...document.querySelectorAll('button')].find(button => /視点|View/i.test(button.textContent)).click());
  } else {
    await until(() => Boolean(globalThis.metaroomSample?.player && globalThis.metaroomSample.host.plugins.has('portal')), 'The sample did not start.');
    await wait(2000);
    await run(({ area, x, z, yaw }) => {
      const { host, player } = globalThis.metaroomSample;
      globalThis.metaroomSample.renderDistance.set('max');
      host.plugins.get('portal').setArea(area);
      player.view.setMode(1);
      player.group.position.set(x, 0, z);
      player.group.rotation.y = yaw;
      player.view.setYaw(yaw);
    }, view);
  }
  // Textures arrive after the first frame of an area.
  await wait(6000);
  await run(() => { document.head.insertAdjacentHTML('beforeend', '<style>body *:not(canvas):not(:has(canvas)){opacity:0!important}</style>'); });
  await wait(600);
  const { data } = await send('Page.captureScreenshot', { format: 'webp', quality: QUALITY });
  socket.close();
  await fetch(endpoint + '/json/close/' + tab.id);
  return Buffer.from(data, 'base64');
}
