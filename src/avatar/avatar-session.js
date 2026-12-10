// 読み込んだアバターの保管（PWA は期限なし、通常ブラウザは最長 maxAgeMs）。
// ファイル本体は IndexedDB に置き、ブラウザ終了で消えるセッション Cookie を目印にする。
// 起動時に Cookie がなければブラウザが再起動されたとみなし、保管分を削除する
const STORE = 'avatar';

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export function createAvatarSession({ dbName, cookieName, maxAgeMs = 24 * 60 * 60 * 1000 }) {
  let queue = Promise.resolve();
  const open = () =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  async function run(mode, fn) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req ? req.result : undefined);
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
  const key = () => (isStandalone() ? 'pwa-current' : 'current');
  const hasCookie = () => document.cookie.split('; ').some((c) => c.startsWith(cookieName + '='));
  const enqueue = (write) => {
    queue = queue.catch(() => {}).then(write);
    return queue;
  };
  const active = () => window.indexedDB && (isStandalone() || hasCookie());

  return {
    // ファイル一覧（{ path, name, guid, blob }）とパーツの表示設定を保存する
    async save(fileEntries, parts) {
      // 同じ名前・サイズ・GUID のファイルは1つにまとめる
      const seen = new Set();
      const entries = fileEntries
        .filter((f) => {
          const id = `${f.name}:${f.blob.size}:${f.guid}`;
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        })
        .map((f) => ({ path: f.path, name: f.name, guid: f.guid, blob: f.blob }));
      // Expires を付けないセッション Cookie（ブラウザを閉じると消える）
      if (!isStandalone()) document.cookie = `${cookieName}=1; path=/; SameSite=Lax`;
      await enqueue(() => run('readwrite', (st) => st.put({ savedAt: Date.now(), entries, parts }, key())));
    },
    // 保存済みのアバターがあれば、パーツの表示設定だけを書き換える
    saveParts(parts) {
      if (!active()) return Promise.resolve();
      return enqueue(async () => {
        const saved = await run('readonly', (st) => st.get(key()));
        if (saved) await run('readwrite', (st) => st.put({ ...saved, parts }, key()));
      });
    },
    clear() {
      if (!isStandalone()) document.cookie = `${cookieName}=; path=/; max-age=0`;
      const k = key();
      enqueue(() => run('readwrite', (st) => st.delete(k))).catch(() => {});
    },
    // 保存済みのアバター（{ entries, parts }）を返す。期限切れやブラウザの再起動後は削除して null を返す
    async load() {
      if (!window.indexedDB) return null;
      if (!isStandalone() && !hasCookie()) {
        await run('readwrite', (st) => st.delete(key()));
        return null;
      }
      const saved = await run('readonly', (st) => st.get(key()));
      if (!saved?.entries || (!isStandalone() && Date.now() - saved.savedAt > maxAgeMs)) {
        this.clear();
        return null;
      }
      return { entries: saved.entries, parts: Array.isArray(saved.parts) ? saved.parts : [] };
    }
  };
}
