// Tracks one-shot render requests, timed wakeups, and explicitly active presentation work.
// The app owns the browser/XR loop; scheduled deadlines only request a frame.
export function createRenderScheduler({
  onInvalidate = () => {},
  now = () => performance.now(),
  schedule = (fn, delay) => setTimeout(fn, delay),
  cancel = (id) => clearTimeout(id)
} = {}) {
  let requested = false;
  let disposed = false;
  let nextLeaseId = 0;
  const leases = new Map();
  const scheduled = new Map();

  function invalidate() {
    if (disposed) return false;
    const changed = !requested;
    requested = true;
    onInvalidate();
    return changed;
  }

  function scheduleAt(time, reason = 'scheduled-render') {
    if (disposed) {
      const release = () => false;
      Object.defineProperty(release, 'active', { value: false });
      return release;
    }
    if (!Number.isFinite(time)) throw new TypeError('Render deadline must be a finite monotonic timestamp');
    const entry = { reason: String(reason), active: true, timer: null };
    const release = () => {
      if (!entry.active) return false;
      entry.active = false;
      if (entry.timer !== null) cancel(entry.timer);
      scheduled.delete(entry);
      return true;
    };
    Object.defineProperty(release, 'active', { get: () => entry.active });
    scheduled.set(entry, entry.reason);
    entry.timer = schedule(() => {
      if (!entry.active || disposed) return;
      entry.active = false;
      scheduled.delete(entry);
      invalidate();
    }, Math.max(0, time - now()));
    return release;
  }

  function scheduleIn(delay, reason = 'scheduled-render') {
    if (!Number.isFinite(delay)) throw new TypeError('Render delay must be finite');
    return scheduleAt(now() + Math.max(0, delay), reason);
  }

  return {
    invalidate,
    keepRendering(reason = 'unspecified') {
      if (disposed) {
        const release = () => false;
        Object.defineProperty(release, 'active', { value: false });
        return release;
      }
      const id = ++nextLeaseId;
      leases.set(id, String(reason));
      // A newly acquired lease must wake a stopped renderer before it can continue.
      invalidate();
      let active = true;
      const release = () => {
        if (!active) return false;
        active = false;
        return leases.delete(id);
      };
      Object.defineProperty(release, 'active', { get: () => active });
      return release;
    },
    scheduleAt,
    scheduleIn,
    consume() {
      if (disposed) return false;
      const wasRequested = requested;
      requested = false;
      return wasRequested;
    },
    dispose() {
      if (disposed) return false;
      disposed = true;
      for (const entry of scheduled.keys()) {
        entry.active = false;
        if (entry.timer !== null) cancel(entry.timer);
      }
      scheduled.clear();
      leases.clear();
      requested = false;
      return true;
    },
    get disposed() { return disposed; },
    get needsFrame() {
      return !disposed && (requested || leases.size > 0);
    },
    get activeReasons() {
      return [...leases.values()];
    },
    get scheduledReasons() {
      return [...scheduled.values()];
    },
    get requested() {
      return requested;
    },
    get activeLeaseCount() {
      return leases.size;
    },
    get activeScheduledCount() {
      return scheduled.size;
    }
  };
}
