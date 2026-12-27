// サンプルの本番ビルドを配信し、インストール済みのChromeで開いて操作する。計測（measure-sample-browser.mjs）と起動確認（verify-sample-browser.mjs）で使う。
// 環境変数 CHROME でChromeの場所を、CHROME_FLAGS で追加の引数（空白区切り）を指定できる。
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preview } from 'vite';

const DEFAULT_CHROME = process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome';
// 場所を移るメニューの並び
export const ROOMS = ['garden', 'room', 'ai-test-room', 'code-lab', 'fambia-factory', 'night-hotel', 'which-shoji'];
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// run({ send, evaluate, until, enter, errors }) を呼び、終わればChromeと配信を止める。
// errors には、ページで捕捉されなかった例外と console.error の内容が入る。timeout は until が待つ時間の上限（ms）。
// failFast が true なら、エラーが出た時点で待つことをやめる
// server を渡すと、ビルドの代わりにその配信（Viteの開発サーバーなど）を開く
export async function withSample({ outDir, query, plugins = [], server: given, ...options }, run) {
  const server = given ?? await preview({ configFile: false, plugins, build: { outDir }, preview: { host: 'localhost', port: 0 } });
  try {
    await withChrome({ url: `http://localhost:${server.httpServer.address().port}/?${query}`, ...options }, async (page) => {
      await page.until('起動', () => Boolean(globalThis.metaroomSample?.player) &&
        Object.values(globalThis.metaroomSample.performance.data().places).some((place) => place.calls?.max > 0));
      const goTo = (room) => page.evaluate((index) => {
        const { host } = globalThis.metaroomSample;
        const [menu] = host.hooks.applyFilters('menu:items', [{ icon: 'video' }]);
        menu.children()[index].run();
      }, ROOMS.indexOf(room));
      // 場所へ移り、その場所を frames 回描くまで待つ。GPUのない環境では時間がかかるため、決まった時間ではなく描画で判断する
      const enter = async (room, frames = 3) => {
        await goTo(room);
        await page.until(`${room} への移動`, (name) => {
          const { player, performance: monitor } = globalThis.metaroomSample;
          if (!player.rooms.currentId()?.startsWith(name)) return false;
          monitor.reset(); // 移動の後に計測を消し、その場所で描いたフレームだけを数える
          return true;
        }, room);
        await page.until(`${room} の描画`, (name, count) => {
          const app = globalThis.metaroomSample;
          app.invalidate?.();
          return Object.entries(app.performance.data().places).some(([id, place]) => id.startsWith(name) && place.frames >= count && place.calls?.max > 0);
        }, room, frames);
      };
      await run({ ...page, goTo, enter });
    });
  } finally {
    await server.close();
  }
}

// url をChromeで開き、run({ send, evaluate, until, errors }) を呼ぶ。終わればChromeを止める
// size は画面の大きさ。見た目を調べない検査では小さくすると、GPUのない環境でも速く終わる
export async function withChrome({ url, timeout = 20000, failFast = false, size = [960, 540] }, run) {
  const profile = await mkdtemp(join(tmpdir(), 'metaroom-sample-'));
  const browser = spawn(process.env.CHROME ?? DEFAULT_CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${size}`,
    '--no-first-run', '--mute-audio', ...(process.env.CHROME_FLAGS?.split(/\s+/).filter(Boolean) ?? []), 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let socket;
  try {
    const endpoint = await new Promise((done, fail) => {
      let text = '';
      browser.once('error', fail);
      browser.once('exit', () => fail(new Error(`Chromeが終了しました\n${text}`)));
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
      const { id: reply, method, params, ...rest } = JSON.parse(data);
      if (method === 'Runtime.exceptionThrown')
        errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error')
        errors.push(params.args.map((arg) => arg.description ?? arg.value).join(' '));
      calls.get(reply)?.(rest);
      calls.delete(reply);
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
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        if (failFast && errors.length) throw new Error(`${label} を待つ間にエラーが発生しました\n${[...new Set(errors)].join('\n')}`);
        if (await evaluate(fn, ...args)) return;
        await wait(100);
      }
      throw new Error(`${label} を待つ間に時間切れになりました\n${[...new Set(errors)].join('\n')}`);
    };

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.navigate', { url });
    await run({ send, evaluate, until, errors });
  } finally {
    socket?.close();
    if (browser.exitCode === null) {
      const closed = new Promise((done) => browser.once('exit', done));
      browser.kill();
      await closed;
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch((error) => console.warn(error.message));
  }
}
