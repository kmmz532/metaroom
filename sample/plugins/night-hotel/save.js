import { CHECKPOINTS } from './game.js';
const KEY = 'metaroom.night-hotel.checkpoints.v1';
export function loadCheckpoints(storage) {
  try {
    const data = JSON.parse(storage.getItem(KEY) || '{}');
    return Object.fromEntries(CHECKPOINTS.filter((n) => Number.isInteger(data[n]) && data[n] >= 0 && data[n] <= 0xffffffff).map((n) => [n, data[n]]));
  } catch { return {}; }
}
export function saveCheckpoint(storage, room, seed) {
  if (!CHECKPOINTS.includes(room)) return false;
  try {
    storage.setItem(KEY, JSON.stringify({ ...loadCheckpoints(storage), [room]: seed >>> 0 }));
    return true;
  } catch { return false; }
}
