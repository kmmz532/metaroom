// Local Destination + transition contract (V2-04).
// Portal, place menu, respawn and invites all issue the same request:
// Destination { worldId, roomId, spawnId }. The arrival side resolves
// position/facing/initial state; presentation (door animation, loading
// UI) stays with the caller. A failed or cancelled transition keeps the
// current safe location instead of dropping the player nowhere.

export function destinationKey(destination) {
  if (!destination || typeof destination !== 'object') return null;
  const { worldId, roomId, spawnId } = destination;
  if (![worldId, roomId, spawnId].every(value => typeof value === 'string' && value)) return null;
  return `${worldId}/${roomId}/${spawnId}`;
}

export function createDestinationRegistry() {
  const destinations = new Map();
  return {
    register(destination, resolve) {
      const key = destinationKey(destination);
      if (!key || typeof resolve !== 'function') {
        throw new Error('destination needs worldId/roomId/spawnId and a resolve function');
      }
      if (destinations.has(key)) throw new Error(`duplicate destination: ${key}`);
      destinations.set(key, { destination: { ...destination }, resolve });
    },
    has: destination => destinations.has(destinationKey(destination)),
    list: () => [...destinations.values()].map(entry => ({ ...entry.destination })),
    // Synchronous arrival for callers that cannot await (portal walk-through).
    resolveSync(destination) {
      const entry = destinations.get(destinationKey(destination));
      if (!entry) return { ok: false, code: 'unknown-destination' };
      let arrival;
      try { arrival = entry.resolve({ ...entry.destination }); }
      catch (error) {
        console.error(error);
        return { ok: false, code: 'transition-failed' };
      }
      if (!arrival || typeof arrival !== 'object' || arrival instanceof Promise) {
        return { ok: false, code: 'invalid-arrival' };
      }
      return { ok: true, destination: { ...entry.destination }, arrival };
    },
    async resolve(destination) {
      const entry = destinations.get(destinationKey(destination));
      if (!entry) return { ok: false, code: 'unknown-destination' };
      const arrival = await entry.resolve({ ...entry.destination });
      if (!arrival || typeof arrival !== 'object') return { ok: false, code: 'invalid-arrival' };
      return { ok: true, destination: { ...entry.destination }, arrival };
    }
  };
}

// One transition at a time: duplicate requests while preparing are refused
// as 'transition-in-progress' (button mashing cannot double-teleport),
// cancel() ends the request before commit without waiting for a stalled
// preparation, and any failure leaves `current` intact.
export function createTransition({ registry, current, apply }) {
  let state = current ?? null;
  let pending = null;
  return {
    current: () => state,
    inProgress: () => pending !== null,
    cancel() {
      if (!pending || pending.committing) return false;
      pending.cancel({ ok: false, code: 'transition-cancelled', current: state });
      pending = null;
      return true;
    },
    async request(destination, { prepare } = {}) {
      if (pending) return { ok: false, code: 'transition-in-progress', current: state };
      const token = { committing: false };
      const cancelled = new Promise(resolve => { token.cancel = resolve; });
      pending = token;
      const travel = async () => {
        try {
          const resolved = await registry.resolve(destination);
          if (!resolved.ok) return { ...resolved, current: state };
          if (prepare && pending === token) await prepare(resolved);
          if (pending !== token) return null; // cancelled: the caller already has its result
          token.committing = true;
          await apply(resolved);
          state = resolved.destination;
          return { ok: true, destination: state, arrival: resolved.arrival };
        } catch {
          return { ok: false, code: 'transition-failed', current: state };
        } finally {
          if (pending === token) pending = null;
        }
      };
      return Promise.race([cancelled, travel()]);
    }
  };
}
