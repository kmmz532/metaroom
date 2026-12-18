// 読み込んだアバターの保管（PWA は期限なし、通常ブラウザは最長 maxAgeMs）。
// ファイル本体は IndexedDB に置き、ブラウザ終了で消えるセッション Cookie を目印にする。
// 起動時に Cookie がなければブラウザが再起動されたとみなし、保管分を削除する
import { openDB } from 'idb';

const STORE = 'avatar';

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export function createAvatarSession({ dbName, cookieName, maxAgeMs = 24 * 60 * 60 * 1000 }) {
  let queue = Promise.resolve();
  // 開いたままにすると、ほかのタブでの更新（バージョン変更）を妨げるため、操作ごとに開いて閉じる
  async function run(fn) {
    const db = await openDB(dbName, 1, { upgrade: (d) => d.createObjectStore(STORE) });
    try {
      return await fn(db);
    } finally {
      db.close();
    }
  }
  const get = (k) => run((db) => db.get(STORE, k));
  const put = (value, k) => run((db) => db.put(STORE, value, k));
  const remove = (k) => run((db) => db.delete(STORE, k));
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
      // 同じ Blob と同じパスの重複登録だけを除く
      const seen = new Map();
      const entries = fileEntries
        .filter((f) => {
          const id = JSON.stringify([f.path, f.name, f.guid]);
          let blobs = seen.get(id);
          if (!blobs) seen.set(id, (blobs = new Set()));
          if (blobs.has(f.blob)) return false;
          blobs.add(f.blob);
          return true;
        })
        .map((f) => ({ path: f.path, name: f.name, guid: f.guid, blob: f.blob }));
      // Expires を付けないセッション Cookie（ブラウザを閉じると消える）
      if (!isStandalone()) document.cookie = `${cookieName}=1; path=/; SameSite=Lax`;
      await enqueue(() => put({ savedAt: Date.now(), entries, parts }, key()));
    },
    // 保存済みのアバターがあれば、パーツの表示設定だけを書き換える
    saveParts(parts) {
      if (!active()) return Promise.resolve();
      return enqueue(async () => {
        const saved = await get(key());
        if (saved) await put({ ...saved, parts }, key());
      });
    },
    clear() {
      if (!isStandalone()) document.cookie = `${cookieName}=; path=/; max-age=0`;
      const k = key();
      enqueue(() => remove(k)).catch(() => {});
    },
    // 保存済みのアバター（{ entries, parts }）を返す。期限切れやブラウザの再起動後は削除して null を返す
    async load() {
      if (!window.indexedDB) return null;
      if (!isStandalone() && !hasCookie()) {
        await remove(key());
        return null;
      }
      const saved = await get(key());
      if (!saved?.entries || (!isStandalone() && Date.now() - saved.savedAt > maxAgeMs)) {
        this.clear();
        return null;
      }
      return { entries: saved.entries, parts: Array.isArray(saved.parts) ? saved.parts : [] };
    }
  };
}
