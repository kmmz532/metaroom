import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const SCOPE = 'https://example.com/room/';
const source = readFileSync(new URL('../src/pwa/sw.js', import.meta.url), 'utf8');

function createWorker() {
  const stores = new Map();
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        match: async (key) => store.get(key)?.clone(),
        put: async (key, response) => void store.set(key, response)
      };
    }
  };
  const site = new Map();
  const requests = [];
  const state = { online: true };
  const fetch = async (target) => {
    const url = new URL(target.url ?? target);
    if (!state.online) throw new TypeError('offline');
    requests.push(url.href);
    const body = site.get(url.origin + url.pathname);
    return body === undefined ? new Response('', { status: 404 }) : new Response(body);
  };
  const listeners = {};
  const self = {
    location: { href: `${SCOPE}sw.js?name=room` },
    registration: { scope: SCOPE },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    }
  };
  vm.runInNewContext(source, { self, caches, fetch, URL, Response, crypto });
  async function send(type, event = {}) {
    const waits = [];
    let response;
    listeners[type]({ ...event, waitUntil: (p) => waits.push(p), respondWith: (p) => (response = p) });
    try {
      return await response;
    } finally {
      // 応答の後に加わる待ち合わせも含めて待つ
      for (let i = 0; i < waits.length; i++) await waits[i];
    }
  }
  const get = async (url, mode = 'no-cors') =>
    (await send('fetch', { request: { method: 'GET', url: new URL(url, SCOPE).href, mode } })).text();
  return {
    stores,
    requests,
    state,
    send,
    get,
    open: (query = '') => get(query, 'navigate'),
    report: (...paths) =>
      send('message', { data: { type: 'cache-urls', urls: paths.map((p) => new URL(p, SCOPE).href) } }),
    deploy(files) {
      site.clear();
      for (const [path, body] of Object.entries(files)) site.set(new URL(path, SCOPE).href, body);
    },
    has: (path) => [...stores.values()].some((s) => s.has(new URL(path, SCOPE).href))
  };
}
const pageOf = (n) => `<script src="./assets/app-aaaaaaa${n}.js"></script>`;
const build = (n) => ({
  '': pageOf(n),
  [`assets/app-aaaaaaa${n}.js`]: `app ${n}`,
  'assets/lib-bbbbbbbb.js': 'lib'
});
async function visit(worker, n) {
  worker.deploy(build(n));
  assert.equal(await worker.open(), pageOf(n));
  await worker.get(`assets/app-aaaaaaa${n}.js`);
  await worker.get('assets/lib-bbbbbbbb.js');
  await worker.report(`assets/app-aaaaaaa${n}.js`, 'assets/lib-bbbbbbbb.js');
}

test('ハッシュの付いたファイルは一度だけ取得し、ページは毎回取得する', async () => {
  const worker = createWorker();
  await visit(worker, 1);
  await visit(worker, 1);
  const count = (path) => worker.requests.filter((u) => u === new URL(path, SCOPE).href).length;
  assert.equal(count(''), 2);
  assert.equal(count('assets/app-aaaaaaa1.js'), 1);
  assert.equal(worker.stores.size, 1);
});

test('更新を重ねても古いビルドのファイルが溜まらず、共通のファイルは残る', async () => {
  const worker = createWorker();
  for (const n of [1, 2, 3, 4]) await visit(worker, n);
  assert.equal(worker.stores.size, 2);
  assert.equal(worker.has('assets/app-aaaaaaa2.js'), false);
  assert.equal(worker.requests.filter((u) => u.endsWith('lib-bbbbbbbb.js')).length, 1);
  worker.state.online = false;
  assert.equal(await worker.open('?debug'), pageOf(4));
  assert.equal(await worker.get('assets/app-aaaaaaa4.js'), 'app 4');
});

test('更新の前から開いているタブは、前のビルドのファイルを読み込める', async () => {
  const worker = createWorker();
  await visit(worker, 1);
  await visit(worker, 2);
  assert.equal(await worker.get('assets/app-aaaaaaa1.js'), 'app 1');
});

test('更新の途中でつながらなくなったら、そろっている前のビルドで起動する', async () => {
  const worker = createWorker();
  await visit(worker, 1);
  for (const n of [2, 3, 4]) {
    worker.deploy(build(n));
    await worker.open();
  }
  assert.ok(worker.stores.size <= 3);
  worker.state.online = false;
  assert.equal(await worker.open(), pageOf(1));
  assert.equal(await worker.get('assets/app-aaaaaaa1.js'), 'app 1');
  // 前のビルドで起動したページの一覧では、新しい世代をそろったとみなさない
  await worker.report('assets/app-aaaaaaa1.js', 'assets/lib-bbbbbbbb.js');
  assert.equal(await worker.open(), pageOf(1));
});

test('ほかのページの表示では、部屋のページを置き換えない', async () => {
  const worker = createWorker();
  worker.deploy({ ...build(1), 'about.html': 'about' });
  await worker.open();
  assert.equal(await worker.get('about.html', 'navigate'), 'about');
  worker.state.online = false;
  assert.equal(await worker.open(), pageOf(1));
});

test('前の形式のキャッシュだけを消す', async () => {
  const worker = createWorker();
  for (const name of ['room-v2', 'room-data', 'other-v2']) worker.stores.set(name, new Map());
  worker.deploy(build(1));
  await worker.send('install');
  await worker.send('activate');
  assert.equal(worker.stores.has('room-v2'), false);
  assert.ok(worker.stores.has('room-data') && worker.stores.has('other-v2'));
  assert.equal(worker.stores.size, 3);
});
