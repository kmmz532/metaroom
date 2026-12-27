import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorldSnapshot, decodeWorldSnapshot, encodeWorldSnapshot, MAX_SNAPSHOT_TEXT_LENGTH } from '../src/world/world-snapshot.js';
import { createHeadlessBaseline } from '../experiments/v2-baseline/headless.js';

const worldId = 'v2-baseline';
function opened() {
  const one = createHeadlessBaseline();
  void one.entities.perform(one.door, 'toggle');
  one.tick();
  return one;
}
const encoded = one => encodeWorldSnapshot(createWorldSnapshot({ worldId, entities: one.entities }));

test('a new World restores the same state, presentation and collider from the encoded text', () => {
  const { ok, text } = encoded(opened());
  assert.equal(ok, true);
  assert.equal(JSON.parse(text).entities.players, undefined, 'participants are not saved');
  const { snapshot } = decodeWorldSnapshot(text);
  const next = createHeadlessBaseline();
  next.entities.load(snapshot.entities);
  next.tick();
  assert.deepEqual({ ...next.door.state }, { open: true, count: 1 });
  assert.equal(next.world.door.mesh.visible, false);
  assert.equal(next.world.rooms.annex.colliders.includes(next.world.door.data), false);
});

test('decoder rejects malformed, incompatible, excessive and non-data snapshots', () => {
  const valid = JSON.parse(encoded(opened()).text);
  const code = change => decodeWorldSnapshot(JSON.stringify({ ...valid, ...change })).code;
  assert.equal(code({}), undefined);
  for (const text of ['{', 'null', '[]', '{}', 3]) assert.equal(decodeWorldSnapshot(text).code, 'invalid-snapshot');
  for (const change of [{ worldId: '' }, { definitionVersion: 0 }, { extra: 1 }, { entities: null },
    { entities: { ...valid.entities, objects: [] } }, { entities: { ...valid.entities, tick: 'x' } }])
    assert.equal(code(change), 'invalid-snapshot', JSON.stringify(change));
  assert.equal(code({ schemaVersion: 2 }), 'unsupported-snapshot-version');
  assert.equal(decodeWorldSnapshot(' '.repeat(MAX_SNAPSHOT_TEXT_LENGTH + 1)).code, 'snapshot-too-large');
  assert.equal(encodeWorldSnapshot({ ...valid, entities: { ...valid.entities, objects: { a: () => {} } } }).code, 'invalid-snapshot');
  let read = false;
  const accessor = { ...valid };
  Object.defineProperty(accessor, 'worldId', { enumerable: true, get() { read = true; return worldId; } });
  assert.equal(encodeWorldSnapshot(accessor).code, 'invalid-snapshot');
  assert.equal(read, false, 'accessors are rejected without invoking them');
});

test('a snapshot whose object state does not match the definition changes nothing, and missing fields use their initial value', () => {
  const { entities } = JSON.parse(encoded(opened()).text);
  const next = createHeadlessBaseline();
  entities.objects['annex-door'].states = { self: 1 };
  assert.throws(() => next.entities.load(entities), /annex-door/);
  assert.deepEqual({ ...next.door.state }, { open: false, count: 0 });
  entities.objects['annex-door'].states = { self: { open: true } };
  next.entities.load(entities);
  assert.deepEqual({ ...next.door.state }, { open: true, count: 0 });
});
