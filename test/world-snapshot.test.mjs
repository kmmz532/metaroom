import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldRuntime } from '../src/world/world-runtime.js';
import { decodeWorldSnapshot, encodeWorldSnapshot, MAX_SNAPSHOT_TEXT_LENGTH } from '../src/world/world-snapshot.js';
import { createBaselineRuntime, applyDoorAction, DOOR_ID } from '../experiments/v2-baseline/device-state.js';
import { createBaselineWorld } from '../experiments/v2-baseline/world.js';

// A different World and object rule, independent of the fixture and Three.js.
function counterWorld(id = 'counter-world', definitionVersion = 1) {
  const world = new WorldRuntime(id, { definitionVersion });
  for (const objectId of ['counter-b', 'counter-a']) {
    world.registerObject({
      id: objectId, typeId: 'counter', initialState: { count: 0 },
      validate: state => Number.isSafeInteger(state?.count) && state.count >= 0,
      actions: {
        increment: { validate: payload => payload === null, apply: state => ({ count: state.count + 1 }) }
      }
    });
  }
  return world;
}
function increment(world, objectId) {
  return world.applyAction({ worldId: world.id, objectId, actionType: 'increment', expectedVersion: world.read(objectId).version, payload: null });
}

test('new World restores the same immutable state and versions through a JSON round trip', () => {
  const original = counterWorld();
  increment(original, 'counter-b');
  increment(original, 'counter-a');
  increment(original, 'counter-a');
  const snapshot = original.createSnapshot();
  assert.deepEqual(snapshot.objects.map(object => object.id), ['counter-a', 'counter-b']);
  assert.equal(Object.isFrozen(snapshot.objects), true);
  assert.equal(Object.isFrozen(snapshot.objects[0].state), true);
  const encoded = encodeWorldSnapshot(snapshot);
  assert.equal(encoded.ok, true);
  const decoded = decodeWorldSnapshot(encoded.text);
  assert.deepEqual(decoded.snapshot, snapshot);
  const restored = counterWorld();
  assert.deepEqual(restored.restoreSnapshot(decoded.snapshot), { ok: true });
  assert.deepEqual(restored.createSnapshot(), snapshot);
  assert.equal(increment(restored, 'counter-a').object.version, 3);
  assert.equal(original.read('counter-a').version, 2);
  assert.deepEqual(restored.restoreSnapshot(snapshot), { ok: false, code: 'restore-not-available' });
});

test('restore rejects incompatible snapshots atomically and permits retry before startup', () => {
  const original = counterWorld();
  increment(original, 'counter-a');
  const snapshot = original.createSnapshot();
  const fresh = counterWorld();
  const before = fresh.createSnapshot();
  for (const [input, code] of [
    [{ ...snapshot, worldId: 'other' }, 'world-mismatch'],
    [{ ...snapshot, schemaVersion: 2 }, 'unsupported-snapshot-version'],
    [{ ...snapshot, definitionVersion: 2 }, 'definition-version-mismatch'],
    [{ ...snapshot, objects: [snapshot.objects[0]] }, 'object-set-mismatch'],
    [{ ...snapshot, objects: [snapshot.objects[0], snapshot.objects[0]] }, 'invalid-snapshot'],
    [{ ...snapshot, objects: [snapshot.objects[0], { ...snapshot.objects[1], typeId: 'door' }] }, 'object-set-mismatch'],
    [{ ...snapshot, objects: [snapshot.objects[0], { ...snapshot.objects[1], state: { count: -1 } }] }, 'invalid-state']
  ]) {
    assert.deepEqual(fresh.restoreSnapshot(input), { ok: false, code });
    assert.deepEqual(fresh.createSnapshot(), before);
  }
  assert.equal(fresh.restoreSnapshot(snapshot).ok, true);
  assert.deepEqual(fresh.createSnapshot(), snapshot);
});

test('restoration cannot rewind a subscribed or operated runtime', () => {
  const original = counterWorld();
  const snapshot = original.createSnapshot();
  const subscribed = counterWorld();
  const unsubscribe = subscribed.subscribe(() => assert.fail('Restore must not emit events'));
  unsubscribe();
  assert.equal(subscribed.restoreSnapshot(snapshot).code, 'restore-not-available');
  const operated = counterWorld();
  increment(operated, 'counter-a');
  assert.equal(operated.restoreSnapshot(snapshot).code, 'restore-not-available');
  assert.equal(operated.read('counter-a').version, 1);
});

test('decoder rejects malformed, excessive and non-data snapshots', () => {
  assert.equal(decodeWorldSnapshot('{').code, 'invalid-snapshot');
  assert.equal(decodeWorldSnapshot(' '.repeat(MAX_SNAPSHOT_TEXT_LENGTH + 1)).code, 'snapshot-too-large');
  const snapshot = counterWorld().createSnapshot();
  const first = snapshot.objects[0];
  for (const state of [{ count: Infinity }, { count: () => 1 }, new Date(), [, 1],
    Object.defineProperty([], '0', { get() { assert.fail('Accessor invoked'); }, enumerable: true })]) {
    assert.equal(encodeWorldSnapshot({ ...snapshot, objects: [{ ...first, state }] }).ok, false);
  }
  assert.equal(encodeWorldSnapshot({ ...snapshot, unexpected: true }).code, 'invalid-snapshot');
});

test('restarting the baseline rebuilds presentation and collider from restored data', () => {
  const original = createBaselineRuntime();
  applyDoorAction(original, 'toggle');
  const { text } = encodeWorldSnapshot(original.createSnapshot());
  const restored = createBaselineRuntime();
  assert.equal(restored.restoreSnapshot(decodeWorldSnapshot(text).snapshot).ok, true);
  const world = createBaselineWorld(undefined, restored);
  assert.equal(restored.read(DOOR_ID).version, 1);
  assert.equal(world.door.mesh.visible, false);
  assert.equal(world.areas.annex.colliders.includes(world.door.data), false);
  world.disposePresentation();
});
