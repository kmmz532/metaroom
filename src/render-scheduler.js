// Tracks one-shot render requests and explicitly active presentation work.
// It does not schedule frames itself; the app owns the browser/XR render loop.
export function createRenderScheduler() {
  let requested = false;
  let nextLeaseId = 0;
  const leases = new Map();

  return {
    // Multiple changes before the next frame collapse into one request.
    invalidate() {
      const changed = !requested;
      requested = true;
      return changed;
    },

    // Keep presentation updates running until the returned release function is called.
    // Releasing twice is harmless, which makes cleanup paths easier to compose.
    keepRendering(reason = 'unspecified') {
      const id = ++nextLeaseId;
      leases.set(id, String(reason));
      let released = false;
      return () => {
        if (released) return false;
        released = true;
        return leases.delete(id);
      };
    },

    // Consume only the one-shot request. Active leases remain active.
    consume() {
      const wasRequested = requested;
      requested = false;
      return wasRequested;
    },

    get needsFrame() {
      return requested || leases.size > 0;
    },

    // A copy for diagnostics; callers cannot mutate scheduler state.
    get activeReasons() {
      return [...leases.values()];
    },

    get requested() {
      return requested;
    },

    get activeLeaseCount() {
      return leases.size;
    }
  };
}
