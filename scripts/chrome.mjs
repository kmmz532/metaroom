// インストール済みのChromeを画面なしで開いて操作する。依存はなく、このファイルだけで動く。
// 環境変数 CHROME でChromeの場所を、CHROME_FLAGS で追加の引数（空白区切り）を指定できる。
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DEFAULT_CHROME = process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome';
const NAVIGATED = /navigated or closed|context was destroyed|Cannot find context/i;
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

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
        // 再読み込みの最中に尋ねると、答える前にページが入れ替わる。次のページへ尋ね直す
        if (await evaluate(fn, ...args).catch((error) => { if (!NAVIGATED.test(error.message)) throw error; })) return;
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
