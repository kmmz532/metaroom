// Shared exhibit state for ai-test-room (V2-08 Sample connection).
// One place owns the logical state of the synced exhibits and, when
// multiplayer is connected, routes changes through the Host authority
// (WorldAction + sequenced events + join snapshot). Exhibits only bind a
// render callback and call cycle/toggle; no sync code lives in exhibits.
import { WorldRuntime } from 'metaroom/world/world-runtime.js';
import { createWorldSharingEndpoint } from 'metaroom/world/world-sharing-endpoint.js';

export const SHARED_EXHIBITS = {
  'weather-dome': { weather: 0, wind: 0, precipitating: true },
  aquarium: { theme: 0, current: 0, feeding: false },
  'globe-browser': { season: 0, city: 0, spinning: true },
  'tidal-orrery': { mode: 0, forward: true },
  'reading-lamp': { on: true },
  science: { optics: 0, fieldReversed: false, relief: 0, drawingHeld: false,
    pendulumPhase: false, harmonic: 0, wavePaused: false, harmonograph: 0,
    moire: 0, alias: 0, tapestry: 0 },
  diary: { page: 0 },
  workshop: { garden: 0, ripple0: 0, ripple1: 0, ripple2: 0, scene: 0, tempo: 0, lighting: 0 }
};
const RANGES = {
  'weather-dome': { weather: 4, wind: 3 },
  aquarium: { theme: 4, current: 3 },
  'globe-browser': { season: 3, city: 4 },
  'tidal-orrery': { mode: 3 },
  'reading-lamp': {},
  science: { optics: 3, relief: 3, harmonic: 3, harmonograph: 4, moire: 5, alias: 3, tapestry: 3 },
  diary: { page: 3 },
  workshop: { garden: 3, ripple0: 4, ripple1: 4, ripple2: 4, scene: 3, tempo: 4, lighting: 3 }
};

function createRuntime() {
  const runtime = new WorldRuntime('ai-test-room');
  for (const [id, initialState] of Object.entries(SHARED_EXHIBITS)) {
    runtime.registerObject({
      id, typeId: 'exhibit', initialState,
      validate: state => Object.entries(state).every(([field, value]) =>
        typeof initialState[field] === 'boolean'
          ? typeof value === 'boolean'
          : Number.isInteger(value) && value >= 0 && value < (RANGES[id][field] ?? 1)),
      actions: {
        cycle: {
          validate: payload => Boolean(RANGES[id][payload?.field]) &&
            Object.keys(payload).length === 1,
          apply: (state, payload) => ({
            ...state, [payload.field]: (state[payload.field] + 1) % RANGES[id][payload.field]
          })
        },
        toggle: {
          validate: payload => typeof initialState[payload?.field] === 'boolean' &&
            Object.keys(payload).length === 1,
          apply: (state, payload) => ({ ...state, [payload.field]: !state[payload.field] })
        }
      }
    });
  }
  return runtime;
}

export function createSharedExhibits({ hooks, multiplayer, invalidate = () => {} }) {
  let runtime = createRuntime();
  let endpoint = null;
  let sessionHostId = null;
  const bindings = new Map(); // objectId -> Set<applyState>
  const notify = objectId => {
    const state = runtime.read(objectId).state;
    for (const apply of bindings.get(objectId) ?? []) apply(state);
  };
  // No runtime subscription: subscribing closes snapshot restore, which a
  // guest needs for the join snapshot. Notify bindings after each act and
  // each incoming sharing message instead.
  const notifyAll = () => {
    for (const id of Object.keys(SHARED_EXHIBITS)) notify(id);
    invalidate();
  };

  function poll() {
    const mp = multiplayer?.();
    if (endpoint) {
      if (!mp?.isConnected() || (sessionHostId && mp.hostId() !== sessionHostId && !mp.isHost())) {
        endpoint.close('host-left');
        endpoint = null;
        sessionHostId = null;
        // Keep the last confirmed state as the new local state.
        const kept = Object.fromEntries(Object.keys(SHARED_EXHIBITS)
          .map(id => [id, runtime.read(id).state]));
        runtime = createRuntime();
        for (const [id, state] of Object.entries(kept))
          for (const [field, value] of Object.entries(state))
            for (let i = 0; i < (typeof value === 'boolean' ? (value !== SHARED_EXHIBITS[id][field] ? 1 : 0) : value); i++)
              runtime.applyAction({ worldId: runtime.id, objectId: id,
                actionType: typeof value === 'boolean' ? 'toggle' : 'cycle',
                expectedVersion: runtime.read(id).version,
                payload: { field } });
      }
      return;
    }
    if (!mp?.isConnected() || !mp.selfId()) return;
    sessionHostId = mp.hostId();
    if (!mp.isHost()) {
      // Guest: start from a fresh replica so the Host snapshot can land.
      runtime = createRuntime();
    }
    endpoint = createWorldSharingEndpoint({
      runtime,
      selfId: mp.selfId(),
      isHost: mp.isHost(),
      members: () => new Set([mp.selfId(), ...mp.members()]),
      send: (name, data) => hooks.emit('multiplayer:send', name, data)
    });
    if (!mp.isHost()) endpoint.join();
  }
  hooks.on('multiplayer:event', (name, data, meta) => {
    if (name.startsWith('world:')) { endpoint?.handleMessage(name, data, meta); notifyAll(); }
  });
  // Session and endpoint polling is simulation work, not a reason to render.
  hooks.on('simulation:tick', () => poll());

  const act = (objectId, actionType, field) => {
    poll();
    const action = { worldId: runtime.id, objectId, actionType,
      expectedVersion: runtime.read(objectId).version, payload: { field } };
    const result = endpoint ? endpoint.requestAction(action)
      : Promise.resolve(runtime.applyAction(action));
    return result.then(value => { notifyAll(); return value; });
  };
  return {
    bind(objectId, applyState) {
      if (!bindings.has(objectId)) bindings.set(objectId, new Set());
      bindings.get(objectId).add(applyState);
      applyState(runtime.read(objectId).state);
    },
    cycle: (objectId, field) => act(objectId, 'cycle', field),
    toggle: (objectId, field) => act(objectId, 'toggle', field),
    state: objectId => runtime.read(objectId).state,
    poll
  };
}
