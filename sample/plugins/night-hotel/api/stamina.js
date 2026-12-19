export const EXHAUSTION_ACTION = 'hotel-exhaustion';
export const EXHAUSTION_SECONDS = 3;
// The default action id is part of the existing avatar/multiplayer contract.
export function createStamina({ actionId = EXHAUSTION_ACTION } = {}) {
  let value = 100, spent = false, exhausted = 0, running = false, pending = false;
  return {
    reset() { value = 100; spent = false; exhausted = 0; running = false; pending = false; },
    fright() { value = 0; spent = true; exhausted = EXHAUSTION_SECONDS; pending = true; running = false; },
    recover(amount = 40) {
      if (!Number.isFinite(amount) || amount <= 0 || value >= 100) return false;
      value = Math.min(100, value + amount);
      if (value >= 50) { spent = false; exhausted = 0; pending = false; }
      return true;
    },
    get value() { return value; },
    get spent() { return spent; },
    get exhausted() { return exhausted; },
    takeExhaustion() { const started = pending; pending = false; return started; },
    get action() { return exhausted > 0 ? { id: actionId, params: {} } : null; },
    speed(dt, sprint) {
      running = Boolean(sprint) && !spent && exhausted <= 0;
      if (exhausted > 0) return 0;
      if (spent) return 2.15;
      if (!running) return 1.6;
      value = Math.max(0, value - Math.max(0, dt || 0) * 10);
      if (!value) { spent = true; exhausted = EXHAUSTION_SECONDS; pending = true; return 0; }
      return value > 50 ? 4.2 : 3;
    },
    tick(dt, seated = false) {
      if (exhausted > 0) exhausted = Math.max(0, exhausted - dt);
      else if (!running || spent) {
        value = Math.min(100, value + dt * (seated ? 16 : 8));
        if (value >= 50) spent = false;
      }
      running = false;
    }
  };
}
