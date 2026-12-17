export const ROOM_COUNT = 8;
export const roomId = (number) => `night-hotel-${number}`;
export const needsKey = (number) => number % 2 === 0;
export const hasThreat = (number) => [3, 6, 8].includes(number);
export const doorNumber = (number) => String(number).padStart(3, '0');

export function createRun() {
  const state = { room: 0, key: false, hidden: false, phase: 'idle', time: 0 };
  function enter(room) {
    Object.assign(state, {
      room,
      key: false,
      hidden: false,
      phase: hasThreat(room) ? 'waiting' : 'safe',
      time: hasThreat(room) ? 3.5 : 0
    });
  }
  function tick(dt) {
    if (!['waiting', 'warning', 'passing'].includes(state.phase)) return;
    state.time -= Math.max(0, dt);
    if (state.time > 0) return;
    if (state.phase === 'waiting') {
      state.phase = 'warning';
      state.time = 6;
    } else if (state.phase === 'warning') {
      state.phase = 'passing';
      state.time = 2.5;
    } else {
      state.phase = state.hidden ? 'safe' : 'failed';
      state.time = 0;
    }
  }
  const canAdvance = () => state.phase === 'safe' && !state.hidden && (!needsKey(state.room) || state.key);
  function finish() {
    if (state.room !== ROOM_COUNT || !canAdvance()) return false;
    state.phase = 'complete';
    return true;
  }
  return { state, enter, tick, canAdvance, finish };
}
