import { WorldRuntime } from 'metaroom/world/world-runtime.js';

export const BASELINE_WORLD_ID = 'v2-baseline';
export const DOOR_ID = 'annex-door';

// A rule definition independent of Three.js, DOM and plugin host.
export function createBaselineRuntime() {
  const runtime = new WorldRuntime(BASELINE_WORLD_ID);
  runtime.registerObject({
    id: DOOR_ID,
    typeId: 'door',
    initialState: { open: false },
    validate: state => state !== null && typeof state === 'object' &&
      Object.keys(state).length === 1 && typeof state.open === 'boolean',
    actions: {
      toggle: {
        validate: payload => payload === null,
        apply: state => ({ open: !state.open })
      },
      'set-open': {
        validate: payload => typeof payload === 'boolean',
        apply: (state, open) => state.open === open ? state : { open }
      }
    }
  });
  return runtime;
}

export function applyDoorAction(runtime, actionType, payload = null) {
  return runtime.applyAction({
    worldId: runtime.id,
    objectId: DOOR_ID,
    actionType,
    expectedVersion: runtime.read(DOOR_ID).version,
    payload
  });
}
