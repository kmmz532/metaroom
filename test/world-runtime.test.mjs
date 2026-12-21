import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldRuntime } from '../src/world/world-runtime.js';
import { commandDoor, createBaselineRuntime, DOOR_ID } from '../experiments/v2-baseline/device-state.js';

const command = (runtime, overrides = {}) => ({
  worldId: runtime.id, objectId: DOOR_ID, type: 'toggle', expectedVersion: 0, payload: null, ...overrides
});

test('the logical device changes and publishes committed state with no renderer or plugin host', () => {
  const runtime = createBaselineRuntime();
  const first = runtime.read(DOOR_ID);
  const events = [];
  const off = runtime.subscribe(event => {
    assert.equal(runtime.read(DOOR_ID), event.object);
    events.push(event);
  });
  const result = runtime.execute(command(runtime));
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.equal(first.state.open, false);
  assert.deepEqual(runtime.read(DOOR_ID), { id: DOOR_ID, typeId: 'door', version: 1, state: { open: true } });
  assert.equal(events.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(events[0])), {
    worldId: runtime.id, type: 'object-state-changed', commandType: 'toggle', object: runtime.read(DOOR_ID)
  });
  assert.throws(() => { runtime.read(DOOR_ID).state.open = false; }, TypeError);
  off();
  assert.equal(commandDoor(runtime, 'toggle').ok, true);
  assert.equal(events.length, 1);
});

test('unknown objects and commands, invalid payloads and stale revisions cannot change state', () => {
  const runtime = createBaselineRuntime();
  let emitted = 0;
  runtime.subscribe(() => emitted++);
  for (const [overrides, code] of [
    [{ worldId: 'other' }, 'invalid-command'],
    [{ objectId: 'missing' }, 'unknown-object'],
    [{ expectedVersion: -1 }, 'invalid-command'],
    [{ type: 'unknown' }, 'unknown-command'],
    [{ type: 'set-open', payload: 'true' }, 'invalid-payload'],
    [{ type: 'set-open', payload: undefined }, 'invalid-payload']
  ]) {
    assert.deepEqual(runtime.execute(command(runtime, overrides)), { ok: false, code });
  }
  assert.equal(runtime.read(DOOR_ID).version, 0);
  assert.equal(emitted, 0);
  assert.equal(runtime.execute(command(runtime)).ok, true);
  assert.deepEqual(runtime.execute(command(runtime)), { ok: false, code: 'version-conflict' });
  assert.equal(runtime.read(DOOR_ID).version, 1);
  assert.equal(emitted, 1);
  assert.equal(commandDoor(runtime, 'set-open', true).changed, false);
  assert.equal(runtime.read(DOOR_ID).version, 1);
  assert.equal(emitted, 1);
});

test('runtime registration and reducer outputs isolate nested data and refuse invalid state', () => {
  const runtime = new WorldRuntime('separate-world');
  const initial = { settings: { level: 1 } };
  const valid = state => Number.isInteger(state?.settings?.level);
  runtime.registerObject({ id: 'device', typeId: 'device', initialState: initial, validate: valid,
    commands: {
      invalid: { validate: () => true, apply: () => ({ settings: { level: 'wrong' } }) },
      throws: { validate: () => true, apply: () => { throw new Error('Rule failed'); } },
      mutate: { validate: () => true, apply: state => { state.settings.level = 3; return state; } }
    }
  });
  initial.settings.level = 5;
  assert.equal(runtime.read('device').state.settings.level, 1);
  const execute = type => runtime.execute({ worldId: runtime.id, objectId: 'device', type, expectedVersion: 0, payload: null });
  assert.deepEqual(execute('invalid'), { ok: false, code: 'invalid-state' });
  assert.deepEqual(execute('throws'), { ok: false, code: 'command-failed' });
  assert.deepEqual(execute('mutate'), { ok: false, code: 'command-failed' });
  assert.equal(runtime.read('device').version, 0);
  assert.equal(runtime.read('device').state.settings.level, 1);
  assert.throws(() => runtime.registerObject({ id: 'device', typeId: 'device', initialState: initial, validate: valid }), /duplicate/);
});

test('observer failure and reentrant commands do not corrupt event order or committed data', () => {
  const runtime = createBaselineRuntime();
  const seen = [];
  runtime.subscribe(() => { throw new Error('Presentation failed'); });
  runtime.subscribe(event => {
    seen.push(event.object.version);
    assert.deepEqual(commandDoor(runtime, 'toggle'), { ok: false, code: 'command-in-progress' });
  });
  const result = commandDoor(runtime, 'toggle');
  assert.equal(result.ok, true);
  assert.equal(result.notificationErrors, 1);
  assert.deepEqual(seen, [1]);
  assert.equal(runtime.read(DOOR_ID).state.open, true);
});
