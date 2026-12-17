// オフラインでも部屋を開けるようにする Service Worker。
// アプリのルートに sw.js として置き、registerPwa({ name }) で登録する（name はキャッシュの名前の頭に付ける）
// - ページなど: 常に通信を優先し、つながらないときだけ保存した内容を使う（更新がすぐ反映される）
// - ルートの assets/ にある、名前にハッシュの付いたファイル（Vite の出力）と CDN のライブラリ:
//   中身が変わらないため、保存した内容を優先する
// 保存先はビルドごとの「世代」に分ける。ページの HTML が変わると新しい世代を作り、使わなくなった世代を消す。
// 前の世代は、更新の前から開いているタブと、新しい世代がそろう前につながらなくなったときのために残す。
// 保存する内容の形式を変えたときは、VERSION の番号を上げる
const PREFIX = (new URL(self.location.href).searchParams.get('name') || 'metaroom') + '-';
const VERSION = 'v3-';
const SCOPE = self.registration.scope;
const COMPLETE = new URL('__complete', SCOPE).href; // 起動に使うファイルがそろった世代に置く目印
const CDN_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com'];

const isApp = (url) => url.href.startsWith(SCOPE);
const isCdn = (url) => url.protocol === 'https:' && CDN_HOSTS.includes(url.hostname);
const isHashed = (url) => isApp(url) && /^assets\/[^/]+-[\w-]{8}\.\w+$/.test((url.origin + url.pathname).slice(SCOPE.length));
// ?debug などの付いたページも、同じ1つのページとして保存する
const isShell = (request, url) =>
  request.mode === 'navigate' && [SCOPE, `${SCOPE}index.html`].includes(url.origin + url.pathname);

// 世代のキャッシュの名前。新しい順
const generations = async () => (await caches.keys()).filter((n) => n.startsWith(PREFIX + VERSION)).reverse();
const createGeneration = () => caches.open(PREFIX + VERSION + crypto.randomUUID());
const current = async () => {
  const [name] = await generations();
  return name ? caches.open(name) : createGeneration();
};
const read = async (name, key) => (await caches.open(name)).match(key, { ignoreVary: true });

// 世代を作る・消す処理が重ならないよう、保存は1つずつ行う
let queue = Promise.resolve();
function enqueue(task) {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

// 206（Range 要求への部分応答）などは Cache API に保存できないため、完全な応答だけを保存する
const save = (key, response) =>
  response.status === 200 ? enqueue(async () => (await current()).put(key, response)) : Promise.resolve();

function saveShell(response) {
  return enqueue(async () => {
    const html = await response.clone().text();
    const names = await generations();
    const saved = names.length ? await read(names[0], SCOPE) : null;
    if (saved && (await saved.text()) === html) return;
    await (await createGeneration()).put(SCOPE, response);
    // 直前の世代と、ファイルのそろった最後の世代だけを残す
    const complete = await findComplete(names);
    await Promise.all(names.filter((n, i) => i > 0 && n !== complete).map((n) => caches.delete(n)));
  });
}
async function findComplete(names) {
  for (const name of names) if (await read(name, COMPLETE)) return name;
  return null;
}

async function lookup(key) {
  for (const name of await generations()) {
    const saved = await read(name, key);
    if (saved) return saved;
  }
  return null;
}
// 前の世代だけにあるファイルを、今の世代へ写す。どの世代にもなければ false
const keep = (key) =>
  enqueue(async () => {
    const names = await generations();
    for (const name of names) {
      const saved = await read(name, key);
      if (!saved) continue;
      if (name !== names[0]) await (await current()).put(key, saved);
      return true;
    }
    return false;
  });
// urls を読み込んだページが、今の世代のものか。前の世代で起動したページの一覧では、今の世代がそろったと判定できないため、
// 今の世代の HTML が指定するスクリプトとスタイルを、すべて読み込んでいるかで見分ける
async function isCurrentPage(urls) {
  const shell = await (await current()).match(SCOPE);
  if (!shell) return false;
  const files = (await shell.text()).matchAll(/["'](?:\.\/)?(assets\/[^"']+\.(?:js|css))["']/g);
  return [...files].every(([, path]) => urls.includes(new URL(path, SCOPE).href));
}
// script タグからの読み込みも中身を確認して保存できるよう、CDN には CORS で要求する
const fetchCdn = (url) => fetch(url, { mode: 'cors', credentials: 'omit' });

self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch(SCOPE, { cache: 'no-cache' })
      .then((res) => (res.ok ? saveShell(res) : null))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const old = (n) => n.startsWith(PREFIX) && /^v\d/.test(n.slice(PREFIX.length)) && !n.startsWith(PREFIX + VERSION);
      await Promise.all((await caches.keys()).filter(old).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  );
});

// ページから、起動に使ったファイルの一覧を受け取る。初回の表示では Service Worker が動く前に読み込みが終わるため、
// ここで保存する。すべてそろえば、今の世代だけでオフラインでも起動できる
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache-urls') return;
  event.waitUntil(
    (async () => {
      await queue;
      if (!(await isCurrentPage(event.data.urls))) return;
      let complete = true;
      await Promise.all(
        event.data.urls.map(async (href) => {
          const url = new URL(href);
          if (!isApp(url) && !isCdn(url)) return;
          try {
            if (await keep(href)) return;
            const response = await (isCdn(url) ? fetchCdn(href) : fetch(href));
            await save(href, response);
          } catch {
            if (isApp(url)) complete = false;
          }
        })
      );
      if (complete) await save(COMPLETE, new Response(''));
    })()
  );
});

async function networkFirst(event, shell) {
  const key = shell ? SCOPE : event.request.url;
  // ページは、ファイルのそろった世代のものを優先する
  const fallback = async () => {
    const complete = shell && (await findComplete(await generations()));
    return complete ? read(complete, key) : lookup(key);
  };
  try {
    const response = await fetch(event.request, { cache: 'no-cache' });
    if (response.status >= 500) return (await fallback()) ?? response;
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil((shell ? saveShell(copy) : save(key, copy)).catch(() => {}));
    }
    return response;
  } catch (err) {
    const saved = await fallback();
    if (saved) return saved;
    throw err;
  }
}

async function cacheFirst(event, load) {
  const key = event.request.url;
  const saved = await lookup(key);
  if (saved) return saved;
  const response = await load();
  event.waitUntil(save(key, response.clone()).catch(() => {}));
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (isCdn(url)) event.respondWith(cacheFirst(event, () => fetchCdn(request.url)));
  else if (isHashed(url)) event.respondWith(cacheFirst(event, () => fetch(request)));
  else if (isApp(url)) event.respondWith(networkFirst(event, isShell(request, url)));
});
