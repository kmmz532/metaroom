export function createStamina() {
  let value = 100, spent = false, exhausted = 0, running = false;
  return {
    reset() { value = 100; spent = false; exhausted = 0; running = false; },
    get value() { return value; },
    get spent() { return spent; },
    get exhausted() { return exhausted; },
    speed(dt, sprint) {
      running = Boolean(sprint) && !spent && exhausted <= 0;
      if (exhausted > 0) return 0;
      if (spent) return 2.15;
      if (!running) return 1.6;
      value = Math.max(0, value - Math.max(0, dt || 0) * 10);
      if (!value) { spent = true; exhausted = 3; return 0; }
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
