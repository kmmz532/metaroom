import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldRuntime } from '../src/world/world-runtime.js';
import { applyDoorAction, createBaselineRuntime, DOOR_ID } from '../experiments/v2-baseline/device-state.js';

const action = (runtime, overrides = {}) => ({
  worldId: runtime.id, objectId: DOOR_ID, actionType: 'toggle', expectedVersion: 0, payload: null, ...overrides
});

test('the logical device changes and publishes committed state with no renderer or plugin host', () => {
  const runtime = createBaselineRuntime();
  const first = runtime.read(DOOR_ID);
  const events = [];
  const off = runtime.subscribe(event => {
    assert.equal(runtime.read(DOOR_ID), event.object);
    events.push(event);
  });
  const result = runtime.applyAction(action(runtime));
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.equal(first.state.open, false);
  assert.deepEqual(runtime.read(DOOR_ID), { id: DOOR_ID, typeId: 'door', version: 1, state: { open: true } });
  assert.equal(events.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(events[0])), {
    worldId: runtime.id, eventType: 'object-state-changed', actionType: 'toggle', object: runtime.read(DOOR_ID)
  });
  assert.throws(() => { runtime.read(DOOR_ID).state.open = false; }, TypeError);
  off();
  assert.equal(applyDoorAction(runtime, 'toggle').ok, true);
  assert.equal(events.length, 1);
});

test('unknown objects and actions, invalid payloads and stale revisions cannot change state', () => {
  const runtime = createBaselineRuntime();
  let emitted = 0;
  runtime.subscribe(() => emitted++);
  for (const [overrides, code] of [
    [{ worldId: 'other' }, 'invalid-world-action'],
    [{ objectId: 'missing' }, 'unknown-object'],
    [{ expectedVersion: -1 }, 'invalid-world-action'],
    [{ actionType: 'unknown' }, 'unknown-world-action'],
    [{ actionType: 'set-open', payload: 'true' }, 'invalid-payload'],
    [{ actionType: 'set-open', payload: undefined }, 'invalid-payload']
  ]) {
    assert.deepEqual(runtime.applyAction(action(runtime, overrides)), { ok: false, code });
  }
  assert.equal(runtime.read(DOOR_ID).version, 0);
  assert.equal(emitted, 0);
  assert.equal(runtime.applyAction(action(runtime)).ok, true);
  assert.deepEqual(runtime.applyAction(action(runtime)), { ok: false, code: 'version-conflict' });
  assert.equal(runtime.read(DOOR_ID).version, 1);
  assert.equal(emitted, 1);
  assert.equal(applyDoorAction(runtime, 'set-open', true).changed, false);
  assert.equal(runtime.read(DOOR_ID).version, 1);
  assert.equal(emitted, 1);
});

test('runtime registration and reducer outputs isolate nested data and refuse invalid state', () => {
  const runtime = new WorldRuntime('separate-world');
  const initial = { settings: { level: 1 } };
  const valid = state => Number.isInteger(state?.settings?.level);
  runtime.registerObject({ id: 'device', typeId: 'device', initialState: initial, validate: valid,
    actions: {
      invalid: { validate: () => true, apply: () => ({ settings: { level: 'wrong' } }) },
      throws: { validate: () => true, apply: () => { throw new Error('Rule failed'); } },
      mutate: { validate: () => true, apply: state => { state.settings.level = 3; return state; } }
    }
  });
  initial.settings.level = 5;
  assert.equal(runtime.read('device').state.settings.level, 1);
  const execute = actionType => runtime.applyAction({ worldId: runtime.id, objectId: 'device', actionType, expectedVersion: 0, payload: null });
  assert.deepEqual(execute('invalid'), { ok: false, code: 'invalid-state' });
  assert.deepEqual(execute('throws'), { ok: false, code: 'world-action-failed' });
  assert.deepEqual(execute('mutate'), { ok: false, code: 'world-action-failed' });
  assert.equal(runtime.read('device').version, 0);
  assert.equal(runtime.read('device').state.settings.level, 1);
  assert.throws(() => runtime.registerObject({ id: 'device', typeId: 'device', initialState: initial, validate: valid }), /duplicate/);
});

test('observer failure and reentrant actions do not corrupt event order or committed data', () => {
  const runtime = createBaselineRuntime();
  const seen = [];
  runtime.subscribe(() => { throw new Error('Presentation failed'); });
  runtime.subscribe(event => {
    seen.push(event.object.version);
    assert.deepEqual(applyDoorAction(runtime, 'toggle'), { ok: false, code: 'world-action-in-progress' });
  });
  const result = applyDoorAction(runtime, 'toggle');
  assert.equal(result.ok, true);
  assert.equal(result.notificationErrors, 1);
  assert.deepEqual(seen, [1]);
  assert.equal(runtime.read(DOOR_ID).state.open, true);
});

test('WorldAction envelope accessors are rejected without invoking them', () => {
  const runtime = createBaselineRuntime();
  const input = action(runtime);
  Object.defineProperty(input, 'payload', { enumerable: true, get() { assert.fail('Accessor invoked'); } });
  assert.deepEqual(runtime.applyAction(input), { ok: false, code: 'invalid-world-action' });
  assert.equal(runtime.read(DOOR_ID).version, 0);
});

test('WorldAction and committed Event have distinct exact JSON contracts', () => {
  const runtime = createBaselineRuntime();
  const request = action(runtime);
  const { actionType, ...legacy } = request;
  for (const invalid of [
    { ...legacy, type: actionType },
    { ...request, type: actionType },
    { ...request, senderId: 'untrusted' },
    { ...legacy, [Symbol('actionType')]: actionType }
  ]) {
    assert.deepEqual(runtime.applyAction(invalid), { ok: false, code: 'invalid-world-action' });
    assert.equal(runtime.read(DOOR_ID).version, 0);
  }
  const { event } = runtime.applyAction(JSON.parse(JSON.stringify(request)));
  assert.deepEqual(Object.keys(event).sort(), ['actionType', 'eventType', 'object', 'worldId']);
  assert.equal(event.actionType, request.actionType);
  assert.equal(event.object.id, request.objectId);
  assert.equal(event.object.version, request.expectedVersion + 1);
  assert.deepEqual(runtime.applyAction(event), { ok: false, code: 'invalid-world-action' });
  assert.equal(runtime.read(DOOR_ID).version, 1);
});
