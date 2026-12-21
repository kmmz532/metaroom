import { sampleAutoBlink } from '@metaroom/avatar/avatar-expression.js';

const SEARCH_STEP_MS = 16;
const MAX_LOOKAHEAD_MS = 8500;

function validClock(clock) {
  return Array.isArray(clock) &&
    clock.length === 2 &&
    Number.isInteger(clock[0]) &&
    clock[0] >= 0 &&
    clock[0] <= 0xffffffff &&
    Number.isSafeInteger(clock[1]) &&
    clock[1] >= 0;
}

export function isAutoBlinking(clock, ageSeconds = 0) {
  if (!validClock(clock)) return false;
  const age = Number.isFinite(ageSeconds) ? Math.max(0, ageSeconds) : 0;
  return sampleAutoBlink(clock[0], clock[1] + age * 1000) > 0;
}

// Returns milliseconds until the next 0 -> visible-blink transition.
// The scan uses the existing sampler, so its seeded schedule remains the single source of truth.
export function nextAutoBlinkIn(clock, ageSeconds = 0) {
  if (!validClock(clock)) return null;
  const age = Number.isFinite(ageSeconds) ? Math.max(0, ageSeconds) : 0;
  const sampleTime = clock[1] + age * 1000;
  if (!Number.isFinite(sampleTime)) return null;

  let blinking = sampleAutoBlink(clock[0], sampleTime) > 0;
  for (let offset = SEARCH_STEP_MS; offset <= MAX_LOOKAHEAD_MS; offset += SEARCH_STEP_MS) {
    const nextBlinking = sampleAutoBlink(clock[0], sampleTime + offset) > 0;
    if (!blinking && nextBlinking) {
      let low = offset - SEARCH_STEP_MS;
      let high = offset;
      while (high - low > 0.5) {
        const middle = (low + high) / 2;
        if (sampleAutoBlink(clock[0], sampleTime + middle) > 0) high = middle;
        else low = middle;
      }
      // Wake just inside the blink, not exactly on the zero-valued boundary.
      return Math.max(1, high + 1);
    }
    blinking = nextBlinking;
  }
  return null;
}

// A shared one-shot timer. Calling update repeatedly does not keep moving an
// already scheduled deadline, and pause/dispose always cancel the outstanding timer.
export function createBlinkWakeup({
  readDelays,
  invalidate,
  now = () => performance.now(),
  schedule = (fn, delay) => setTimeout(fn, delay),
  cancel = (id) => clearTimeout(id)
}) {
  let timer = null;
  let scheduledAt = null;
  let paused = false;
  let disposed = false;

  function clear() {
    if (timer !== null) cancel(timer);
    timer = null;
    scheduledAt = null;
  }

  function update() {
    if (paused || disposed) return;
    const delays = readDelays().filter((delay) => Number.isFinite(delay) && delay >= 0);
    if (!delays.length) {
      clear();
      return;
    }
    const delay = Math.min(...delays);
    const target = now() + delay;
    if (timer !== null && scheduledAt !== null && Math.abs(target - scheduledAt) < 24) return;
    clear();
    scheduledAt = target;
    timer = schedule(() => {
      timer = null;
      scheduledAt = null;
      if (!paused && !disposed) invalidate();
    }, Math.max(0, delay));
  }

  function pause() {
    paused = true;
    clear();
  }

  function resume() {
    if (disposed) return;
    paused = false;
    update();
  }

  function dispose() {
    disposed = true;
    clear();
  }

  return { update, pause, resume, dispose };
}
