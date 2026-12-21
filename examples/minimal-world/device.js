// Minimal creator example: a counter device built only on the public
// 'metaroom/world' entry. Copy this folder as a starting point.
import { WorldRuntime } from 'metaroom/world';

export const COUNTER_ID = 'counter';
export const COUNTER_MAX = 10;

export function createCounterRuntime(worldId = 'minimal-world') {
  const runtime = new WorldRuntime(worldId);
  runtime.registerObject({
    id: COUNTER_ID,
    typeId: 'counter',
    initialState: { count: 0 },
    validate: state => Number.isInteger(state.count) &&
      state.count >= 0 && state.count <= COUNTER_MAX,
    actions: {
      increment: {
        validate: payload => payload === null,
        apply: state => state.count >= COUNTER_MAX ? state : { count: state.count + 1 }
      },
      reset: {
        validate: payload => payload === null,
        apply: state => state.count === 0 ? state : { count: 0 }
      }
    }
  });
  return runtime;
}

export function counterAction(runtime, actionType) {
  return runtime.applyAction({
    worldId: runtime.id,
    objectId: COUNTER_ID,
    actionType,
    expectedVersion: runtime.read(COUNTER_ID).version,
    payload: null
  });
}
