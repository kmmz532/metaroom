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
    [{ ...snapshot, schemaVersion: 3 }, 'unsupported-snapshot-version'],
    [{ ...snapshot, definitionVersion: 2 }, 'definition-version-mismatch'],
    [{ ...snapshot, objects: [snapshot.objects[0]], placements: snapshot.placements.filter(item => item.objectId === snapshot.objects[0].id) }, 'object-set-mismatch'],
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
  assert.equal(world.rooms.annex.colliders.includes(world.door.data), false);
  world.disposePresentation();
});


test('registered object types create and remove independent instances', () => {
  const runtime = new WorldRuntime('dynamic-world');
  runtime.registerObjectType({
    typeId: 'counter',
    validate: state => Number.isSafeInteger(state?.count) && state.count >= 0,
    actions: {
      increment: { validate: payload => payload === null, apply: state => ({ count: state.count + 1 }) }
    }
  });
  const first = runtime.createObject({ id: 'counter-a', typeId: 'counter', initialState: { count: 0 } });
  const second = runtime.createObject({ id: 'counter-b', typeId: 'counter', initialState: { count: 4 } });
  assert.equal(first.active, true);
  assert.equal(second.active, true);
  const result = runtime.applyAction({
    worldId: runtime.id, objectId: 'counter-b', actionType: 'increment', expectedVersion: 0, payload: null
  });
  assert.equal(result.object.state.count, 5);
  const removed = runtime.removeObject('counter-a');
  assert.equal(removed.ok, true);
  assert.equal(first.disposed, true);
  assert.equal(runtime.object('counter-a'), undefined);
  assert.equal(runtime.removeObject('counter-a').code, 'unknown-object');
  assert.deepEqual(runtime.createSnapshot().objects.map(object => object.id), ['counter-b']);
});

test('snapshot restore recreates and removes dynamic instances atomically', () => {
  const original = new WorldRuntime('dynamic-restore');
  original.registerObjectType({
    typeId: 'counter',
    validate: state => Number.isSafeInteger(state?.count) && state.count >= 0,
    actions: {
      increment: { validate: payload => payload === null, apply: state => ({ count: state.count + 1 }) }
    }
  });
  original.createObject({ id: 'counter-a', typeId: 'counter', initialState: { count: 2 } });
  original.createObject({ id: 'counter-b', typeId: 'counter', initialState: { count: 7 } });
  const snapshot = original.createSnapshot();

  const restored = new WorldRuntime('dynamic-restore');
  restored.registerObjectType({
    typeId: 'counter',
    validate: state => Number.isSafeInteger(state?.count) && state.count >= 0,
    actions: {
      increment: { validate: payload => payload === null, apply: state => ({ count: state.count + 1 }) }
    }
  });
  restored.createObject({ id: 'temporary', typeId: 'counter', initialState: { count: 99 } });
  assert.equal(restored.restoreSnapshot(snapshot).ok, true);
  assert.equal(restored.object('temporary'), undefined);
  assert.equal(restored.object('counter-a').active, true);
  assert.equal(restored.read('counter-a').state.count, 2);
  assert.equal(restored.read('counter-b').state.count, 7);
  assert.deepEqual(restored.createSnapshot(), snapshot);
  assert.equal(restored.applyAction({
    worldId: restored.id, objectId: 'counter-a', actionType: 'increment', expectedVersion: 0, payload: null
  }).object.state.count, 3);
});

test('dynamic snapshot restore rejects unknown types and invalid state without partial mutation', () => {
  const runtime = new WorldRuntime('dynamic-atomic');
  runtime.registerObjectType({
    typeId: 'counter', validate: state => Number.isSafeInteger(state?.count) && state.count >= 0,
    actions: {}
  });
  runtime.createObject({ id: 'existing', typeId: 'counter', initialState: { count: 1 } });
  const before = runtime.createSnapshot();
  const invalid = { ...before, objects: [
    ...before.objects,
    { id: 'unknown', typeId: 'missing-type', version: 0, state: {} }
  ], placements: [
    ...before.placements,
    { objectId: 'unknown', parentGroupId: null, transform: {} }
  ] };
  assert.equal(runtime.restoreSnapshot(invalid).code, 'object-set-mismatch');
  assert.deepEqual(runtime.createSnapshot(), before);
  const badState = { ...before, objects: [
    { id: 'new', typeId: 'counter', version: 0, state: { count: -1 } }
  ], placements: [
    { objectId: 'new', parentGroupId: null, transform: {} }
  ] };
  assert.equal(runtime.restoreSnapshot(badState).code, 'invalid-state');
  assert.deepEqual(runtime.createSnapshot(), before);
});


test('dynamic object lifecycle events are committed and observers cannot re-enter mutations', () => {
  const runtime = new WorldRuntime('dynamic-events');
  runtime.registerObjectType({
    typeId: 'counter', validate: state => Number.isSafeInteger(state?.count),
    actions: {}
  });
  const events = [];
  runtime.subscribe(event => {
    events.push(event.eventType);
    assert.equal(runtime.removeObject(event.object.id).code, 'world-action-in-progress');
  });
  const object = runtime.createObject({ id: 'one', typeId: 'counter', initialState: { count: 1 } });
  assert.equal(object.active, true);
  const removed = runtime.removeObject('one');
  assert.equal(removed.ok, true);
  assert.equal(object.disposed, true);
  assert.deepEqual(events, ['object-created', 'object-removed']);
});


test('ObjectGroup hierarchy composes transforms and reparents without moving objects', () => {
  const runtime = counterWorld('group-world');
  runtime.createGroup({ id: 'building', transform: { position: { x: 10, y: 0, z: 0 }, yaw: 0, scale: 2 } });
  runtime.createGroup({ id: 'floor', parentId: 'building', transform: { position: { x: 0, y: 0, z: 3 } } });
  runtime.setObjectTransform('counter-a', { position: { x: 12, y: 0, z: 6 } });
  const before = runtime.objectWorldTransform('counter-a');
  assert.ok(Math.abs(before.position.x - 12) < 1e-9);
  assert.ok(Math.abs(before.position.z - 6) < 1e-9);
  runtime.reparentObject('counter-a', 'floor', { mode: 'keep-world' });
  assert.deepEqual(runtime.objectWorldTransform('counter-a'), before);
  runtime.setGroupTransform('building', { position: { x: 20, y: 0, z: 0 }, yaw: 0, scale: 2 });
  assert.ok(Math.abs(runtime.objectWorldTransform('counter-a').position.x - 22) < 1e-9);
  assert.ok(Math.abs(runtime.objectWorldTransform('counter-a').position.z - 6) < 1e-9);
});

test('ObjectGroup rejects cycles and supports keep-local reparent and ungroup', () => {
  const runtime = counterWorld('group-cycle');
  runtime.createGroup({ id: 'a' });
  runtime.createGroup({ id: 'b', parentId: 'a', transform: { position: { x: 2, y: 0, z: 0 } } });
  assert.equal(runtime.reparentGroup('a', 'b').code, 'group-cycle');
  runtime.createGroup({ id: 'other', transform: { position: { x: 8, y: 0, z: 0 } } });
  runtime.reparentGroup('b', 'other', { mode: 'keep-local' });
  assert.equal(runtime.group('b').transform.position.x, 2);
  runtime.reparentObject('counter-b', 'b', { mode: 'keep-local' });
  const result = runtime.ungroup('b');
  assert.equal(result.ok, true);
  assert.equal(runtime.group('b'), undefined);
  assert.equal(runtime.objectWorldTransform('counter-b').position.x, 10);
});

test('ObjectGroup hierarchy round-trips through snapshots and validates atomically', () => {
  const original = counterWorld('group-snapshot');
  original.createGroup({ id: 'root', transform: { position: { x: 4, y: 1, z: -2 }, yaw: 0.4, scale: 1.5 } });
  original.createGroup({ id: 'nested', parentId: 'root', transform: { position: { x: 2, y: 0, z: 0 } } });
  original.reparentObject('counter-a', 'nested', { mode: 'keep-local' });
  const snapshot = original.createSnapshot();
  assert.equal(snapshot.schemaVersion, 2);
  const decoded = decodeWorldSnapshot(encodeWorldSnapshot(snapshot).text);
  assert.deepEqual(decoded.snapshot, snapshot);
  const restored = counterWorld('group-snapshot');
  assert.equal(restored.restoreSnapshot(decoded.snapshot).ok, true);
  assert.deepEqual(restored.createSnapshot(), snapshot);
  const invalidTarget = counterWorld('group-snapshot');
  const beforeInvalid = invalidTarget.createSnapshot();
  const invalid = { ...snapshot, groups: [...snapshot.groups, { id: 'cycle', parentId: 'cycle', transform: {} }] };
  assert.equal(invalidTarget.restoreSnapshot(invalid).code, 'invalid-snapshot');
  assert.deepEqual(invalidTarget.createSnapshot(), beforeInvalid);
  const before = restored.createSnapshot();
  assert.deepEqual(restored.createSnapshot(), before);
});

test('legacy schema v1 snapshots migrate to an identity ObjectGroup hierarchy', () => {
  const runtime = counterWorld('legacy-group');
  const current = runtime.createSnapshot();
  const legacy = {
    schemaVersion: 1, worldId: current.worldId, definitionVersion: current.definitionVersion,
    objects: current.objects
  };
  const decoded = decodeWorldSnapshot(JSON.stringify(legacy));
  assert.equal(decoded.ok, true);
  assert.equal(decoded.snapshot.schemaVersion, 2);
  assert.deepEqual(decoded.snapshot.groups, []);
  assert.equal(decoded.snapshot.placements.length, current.objects.length);
});


test('ObjectGroup cloning assigns new IDs and remaps type-specific internal references', () => {
  const runtime = new WorldRuntime('group-clone');
  runtime.registerObjectType({
    typeId: 'linked',
    validate: state => typeof state.name === 'string' && (state.target === null || typeof state.target === 'string'),
    cloneState: (state, { objectIds }) => ({
      ...state, target: state.target === null ? null : objectIds[state.target] ?? state.target
    }),
    actions: {}
  });
  runtime.createGroup({ id: 'root' });
  runtime.createGroup({ id: 'nested', parentId: 'root', transform: { position: { x: 2, y: 0, z: 0 } } });
  runtime.createObject({ id: 'one', typeId: 'linked', initialState: { name: 'one', target: 'two' } });
  runtime.createObject({ id: 'two', typeId: 'linked', initialState: { name: 'two', target: 'one' } });
  runtime.reparentObject('one', 'root', { mode: 'keep-local' });
  runtime.reparentObject('two', 'nested', { mode: 'keep-local' });
  const result = runtime.cloneGroup('root', {
    groupIds: { root: 'root-copy', nested: 'nested-copy' },
    objectIds: { one: 'one-copy', two: 'two-copy' }
  });
  assert.equal(result.ok, true);
  assert.equal(runtime.group('nested-copy').parentId, 'root-copy');
  assert.equal(runtime.read('one-copy').state.target, 'two-copy');
  assert.equal(runtime.read('two-copy').state.target, 'one-copy');
  assert.deepEqual(runtime.objectWorldTransform('two-copy'), runtime.objectWorldTransform('two'));
  assert.equal(runtime.read('one-copy').version, 0);
  assert.equal(runtime.cloneGroup('root', {
    groupIds: { root: 'duplicate-root', nested: 'nested-copy' },
    objectIds: { one: 'duplicate-one', two: 'duplicate-two' }
  }).code, 'duplicate-clone-id');
});

test('ObjectGroup clone rejects fixed objects and incomplete ID maps without partial changes', () => {
  const runtime = counterWorld('group-clone-atomic');
  runtime.createGroup({ id: 'root' });
  runtime.reparentObject('counter-a', 'root', { mode: 'keep-local' });
  const before = runtime.createSnapshot();
  assert.equal(runtime.cloneGroup('root', {
    groupIds: { root: 'copy-root' }, objectIds: { 'counter-a': 'copy-counter' }
  }).code, 'object-not-cloneable');
  assert.equal(runtime.cloneGroup('root', { groupIds: {}, objectIds: {} }).code, 'invalid-clone-ids');
  assert.deepEqual(runtime.createSnapshot(), before);
});
