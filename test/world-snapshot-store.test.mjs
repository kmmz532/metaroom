import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldSnapshotStore } from '../src/platform/world-snapshot-store.js';
import { createWorldSnapshot } from '../src/world/world-snapshot.js';
import { createHeadlessBaseline } from '../experiments/v2-baseline/headless.js';

const worldId = 'v2-baseline';
function baseline() {
  const { entities, door, tick } = createHeadlessBaseline();
  return {
    toggle() { void entities.perform(door, 'toggle'); tick(); },
    // 保存しない参加者の一覧を除いた形
    snapshot() {
      const made = JSON.parse(JSON.stringify(createWorldSnapshot({ worldId, entities })));
      delete made.entities.players;
      return made;
    }
  };
}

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
  const world = baseline();
  assert.deepEqual(await store.load(worldId), { ok: true, snapshot: null, revision: null });
  const first = world.snapshot();
  assert.deepEqual(await store.save(first), { ok: true, revision: 1 });
  world.toggle();
  const changed = world.snapshot();
  assert.deepEqual(await store.save(changed, { expectedRevision: 1 }), { ok: true, revision: 2 });
  assert.deepEqual(await store.save(first, { expectedRevision: 1 }), { ok: false, code: 'save-conflict' });
  assert.deepEqual(await store.load(worldId), { ok: true, snapshot: changed, revision: 2 });
  assert.equal(db.closes(), 5);
});

test('failed transaction and non-compatible stored records do not overwrite prior data', async () => {
  const db = database();
  const store = new WorldSnapshotStore({ open: db.open });
  const world = baseline();
  const snapshot = world.snapshot();
  await store.save(snapshot);
  const original = db.records.get(worldId);
  db.failCommit(true);
  world.toggle();
  assert.equal((await store.save(world.snapshot(), { expectedRevision: 1 })).code, 'storage-unavailable');
  assert.equal(db.records.get(worldId), original);
  db.failCommit(false);
  assert.equal((await store.save({ ...snapshot, definitionVersion: 2 }, { expectedRevision: 1 })).code, 'definition-version-mismatch');
  assert.equal(db.records.get(worldId), original);
  const broken = { revision: 1, text: '{' };
  db.records.set(worldId, broken);
  assert.equal((await store.load(worldId)).code, 'invalid-snapshot');
  assert.equal((await store.save(snapshot, { expectedRevision: 1 })).code, 'invalid-snapshot');
  assert.equal(db.records.get(worldId), broken);
  db.failOpen(true);
  assert.equal((await store.load(worldId)).code, 'storage-unavailable');
});
