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
