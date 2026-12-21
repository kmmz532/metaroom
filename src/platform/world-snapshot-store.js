import { decodeWorldSnapshot, encodeWorldSnapshot } from '../world/world-snapshot.js';
import { validId } from '../world/world-data.js';

const STORE = 'world-snapshots';
const refused = code => ({ ok: false, code });

async function openDatabase(name) {
  const { openDB } = await import('idb');
  return openDB(name, 1, {
    upgrade(db) { db.createObjectStore(STORE); }
  });
}

function decodeRecord(record, worldId) {
  if (record === undefined) return { ok: true, snapshot: null, revision: null };
  if (!record || !Number.isSafeInteger(record.revision) || record.revision < 1)
    return refused('invalid-save-record');
  const decoded = decodeWorldSnapshot(record.text);
  if (!decoded.ok) return decoded;
  if (decoded.snapshot.worldId !== worldId) return refused('world-mismatch');
  return { ...decoded, revision: record.revision };
}

// Database revision is independent of object versions. Compare and write in
// one readwrite transaction so stale tabs cannot overwrite a newer snapshot.
export class WorldSnapshotStore {
  #dbName;
  #open;

  constructor({ dbName = 'metaroom-world-snapshots', open = openDatabase } = {}) {
    this.#dbName = dbName;
    this.#open = open;
  }

  async load(worldId) {
    if (!validId(worldId)) return refused('invalid-world-id');
    let db;
    try {
      db = await this.#open(this.#dbName);
      return decodeRecord(await db.get(STORE, worldId), worldId);
    } catch { return refused('storage-unavailable'); }
    finally { db?.close(); }
  }

  async save(input, { expectedRevision = null } = {}) {
    if (expectedRevision !== null && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1))
      return refused('invalid-save-revision');
    const encoded = encodeWorldSnapshot(input);
    if (!encoded.ok) return encoded;
    const { snapshot } = encoded;
    let db, tx;
    try {
      db = await this.#open(this.#dbName);
      tx = db.transaction(STORE, 'readwrite');
      // Observe rejection early; the awaited transaction still determines success.
      const done = tx.done;
      done.catch(() => {});
      const previous = decodeRecord(await tx.store.get(snapshot.worldId), snapshot.worldId);
      let result = previous;
      if (previous.ok) {
        if (previous.revision !== expectedRevision) result = refused('save-conflict');
        else if (previous.snapshot && previous.snapshot.definitionVersion !== snapshot.definitionVersion)
          result = refused('definition-version-mismatch');
        else if (previous.revision === Number.MAX_SAFE_INTEGER) result = refused('save-revision-exhausted');
        else {
          const revision = (previous.revision ?? 0) + 1;
          await tx.store.put({ revision, text: encoded.text }, snapshot.worldId);
          result = { ok: true, revision };
        }
      }
      await done;
      return result;
    } catch {
      try { tx?.abort(); } catch { /* Transaction already completed or aborted. */ }
      return refused('storage-unavailable');
    } finally { db?.close(); }
  }
}
