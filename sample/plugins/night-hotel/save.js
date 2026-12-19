import { validDifficulty, checkpointsFor } from './game.js';
import { createCheckpointStore } from './api/index.js';
const KEY = 'metaroom.night-hotel.checkpoints.v1';
const keyFor = difficulty => difficulty==='hard' ? KEY+'.hard' : KEY;
const storeFor = difficulty => createCheckpointStore(keyFor(difficulty), checkpointsFor(difficulty));
export function loadCheckpoints(storage, difficulty = 'classic') {
  return storeFor(difficulty).load(storage);
}
export function saveCheckpoint(storage, room, seed, difficulty = 'classic') {
  return validDifficulty(difficulty) && storeFor(difficulty).save(storage, room, seed);
}
