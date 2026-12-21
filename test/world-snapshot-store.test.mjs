import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldSnapshotStore } from '../src/platform/world-snapshot-store.js';
import { createBaselineRuntime, applyDoorAction } from '../experiments/v2-baseline/device-state.js';

// An injected transaction double verifies the store contract, not IndexedDB itself.
function database() {
  const records = new Map();
  let failCommit = false;
  let failOpen = false;
  let closes = 0;
  const open = async () => {
    if (failOpen) throw new Error('Database unavailable');
    return {
      get: async (store, id) => { assert.equal(store, 'world-snapshots'); return records.get(id); },
      close: () => closes++,
      transaction(store, mode) {
        assert.equal(store, 'world-snapshots');
        assert.equal(mode, 'readwrite');
        let pending;
        return {
          store: {
            get: async id => records.get(id),
            put: async (record, id) => { pending = [id, record]; }
          },
          get done() {
            // Resolve only after the read/put awaits have run.
            return new Promise((resolve, reject) => setImmediate(() => {
              if (failCommit) reject(new Error('Write failed'));
              else {
                if (pending) records.set(...pending);
                resolve();
              }
            }));
          },
          abort() { pending = undefined; }
        };
      }
    };
  };
  return { records, open, failCommit: value => { failCommit = value; },
    failOpen: value => { failOpen = value; }, closes: () => closes };
}

test('save/load preserve the snapshot and reject a stale persistence revision', async () => {
  const db = database();
  const store = new WorldSnapshotStore({ open: db.open });
  const runtime = createBaselineRuntime();
  assert.deepEqual(await store.load(runtime.id), { ok: true, snapshot: null, revision: null });
  const first = runtime.createSnapshot();
  assert.deepEqual(await store.save(first), { ok: true, revision: 1 });
  applyDoorAction(runtime, 'toggle');
  const changed = runtime.createSnapshot();
  assert.deepEqual(await store.save(changed, { expectedRevision: 1 }), { ok: true, revision: 2 });
  assert.deepEqual(await store.save(first, { expectedRevision: 1 }), { ok: false, code: 'save-conflict' });
  assert.deepEqual(await store.load(runtime.id), { ok: true, snapshot: changed, revision: 2 });
  assert.equal(db.closes(), 5);
});

test('failed transaction and non-compatible stored records do not overwrite prior data', async () => {
  const db = database();
  const store = new WorldSnapshotStore({ open: db.open });
  const runtime = createBaselineRuntime();
  const snapshot = runtime.createSnapshot();
  await store.save(snapshot);
  const original = db.records.get(runtime.id);
  db.failCommit(true);
  applyDoorAction(runtime, 'toggle');
  assert.equal((await store.save(runtime.createSnapshot(), { expectedRevision: 1 })).code, 'storage-unavailable');
  assert.equal(db.records.get(runtime.id), original);
  db.failCommit(false);
  assert.equal((await store.save({ ...snapshot, definitionVersion: 2 }, { expectedRevision: 1 })).code, 'definition-version-mismatch');
  assert.equal(db.records.get(runtime.id), original);
  const broken = { revision: 1, text: '{' };
  db.records.set(runtime.id, broken);
  assert.equal((await store.load(runtime.id)).code, 'invalid-snapshot');
  assert.equal((await store.save(snapshot, { expectedRevision: 1 })).code, 'invalid-snapshot');
  assert.equal(db.records.get(runtime.id), broken);
  db.failOpen(true);
  assert.equal((await store.load(runtime.id)).code, 'storage-unavailable');
});
