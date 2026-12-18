import { mediaSource } from './media-source.js';

const MAX_POSITION = 864000;

// Do not publish signed URLs, credentials or fragments.
export function sharedSource(value) {
  const source = mediaSource(value);
  if (!source || source.url.length > 2048) return null;
  const url = new URL(source.url);
  return source.kind !== 'video' || (!url.search && !url.hash) ? source.url : null;
}

export function validPlayback(value) {
  return value === null || (typeof value?.url === 'string' && sharedSource(value.url) === value.url &&
    Number.isFinite(value.position) && value.position >= 0 && value.position <= MAX_POSITION &&
    typeof value.paused === 'boolean' && Number.isSafeInteger(value.at) && value.at >= 0);
}

export function positionAt(state, now = Date.now(), duration = Infinity) {
  const elapsed = state.paused ? 0 : Math.max(0, (now - state.at) / 1000);
  return Math.min(MAX_POSITION, duration, state.position + elapsed);
}

export function playbackState(url, position = 0, paused = false, at = Date.now()) {
  return { url, position: Math.min(MAX_POSITION, Math.max(0, position)), paused, at };
}

function equal(a, b) {
  return a === b || (!!a && !!b && a.url === b.url && a.position === b.position && a.paused === b.paused && a.at === b.at);
}

// The room timeline is independent of the local player (visibility, buffering, autoplay).
// Each edit is a single locked transaction, not an event emitted by a follower.
export function createSharedVideo({ key, define, multiplayer, changed }) {
  let state = null;
  let pending = false;
  let disposed = false;
  function apply(value) {
    if (equal(state, value)) return;
    state = value;
    changed(value);
  }
  const off = define(key, { read: () => state, apply, validate: validPlayback, equal, lock: true });
  async function edit(update) {
    if (pending || disposed) return false;
    pending = true;
    const mp = multiplayer();
    const connected = mp?.isConnected();
    let acquired = false;
    try {
      if (connected) {
        acquired = await mp.locks.acquire(key);
        if (!acquired || disposed || !mp.isConnected()) return false;
      }
      const previous = state;
      const next = update(state);
      if (next === undefined || !validPlayback(next)) return false;
      apply(next);
      if (connected && !(await mp.flush(key))) {
        // StateSync normally restores the host's value on rejection. On timeout
        // restore only if the optimistic value is still present.
        if (state === next) apply(previous);
        return false;
      }
      return true;
    } finally {
      if (acquired) mp.locks.release(key);
      pending = false;
    }
  }
  return { read: () => state, edit, dispose() { disposed = true; off(); } };
}
