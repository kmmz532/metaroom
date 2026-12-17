import { validDifficulty } from './game.js';
import { CHECKPOINTS } from '../../rooms/night-hotel/room-plan.js';
const KEY = 'metaroom.night-hotel.checkpoints.v1';
const keyFor = difficulty => difficulty==='hard' ? KEY+'.hard' : KEY;
export function loadCheckpoints(storage, difficulty = 'classic') {
  try {
    const data = JSON.parse(storage.getItem(keyFor(difficulty)) || '{}');
    return Object.fromEntries(CHECKPOINTS.filter((n) => Number.isInteger(data[n]) && data[n] >= 0 && data[n] <= 0xffffffff).map((n) => [n, data[n]]));
  } catch { return {}; }
}
export function saveCheckpoint(storage, room, seed, difficulty = 'classic') {
  if (!CHECKPOINTS.includes(room)||!validDifficulty(difficulty)) return false;
  try {
    storage.setItem(keyFor(difficulty), JSON.stringify({ ...loadCheckpoints(storage,difficulty), [room]: seed >>> 0 }));
    return true;
  } catch { return false; }
}
