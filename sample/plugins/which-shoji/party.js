import { ROOM_DEPTH, SHOJI_ORIGIN, roomCentre } from '../../rooms/which-shoji/layout.js';
import { shojiRoomAt } from './companion-game.js';

export const roomProgress = (room, position) => (roomCentre(room) + ROOM_DEPTH / 2 - (position.z - SHOJI_ORIGIN.z)) / ROOM_DEPTH;

// One exposure per pass: a ward must not be consumed again on the next frame.
export function updateShojiParty(run, members, motion, dt, isHidden) {
  const e = run.encounter;
  for (const { id, position } of members) {
    if (!position || run.failureFor(id)) continue;
    const previous = motion.get(id);
    const still = previous && Math.hypot(position.x - previous.x, position.z - previous.z) <= .025
      ? previous.still + dt : 0;
    const hit = previous?.hit;
    const state = { x: position.x, z: position.z, still, hit };
    motion.set(id, state);
    if (!e) { state.hit = null; continue; }
    const room = shojiRoomAt(position);
    if (room !== e.room) continue;
    const exposed = e.phase === 'passing' && e.time >= .65 && !isHidden(room, position) && (e.kind !== 'listener' || still < .60) ||
      e.phase === 'chase' && roomProgress(room, position) < -.18 + 1.24 * e.time / e.duration;
    const key = e.room + ':' + e.kind + ':' + e.phase + ':' + e.pass;
    if (exposed && hit !== key) {
      state.hit = key;
      run.eliminate(id, e.kind, room);
    }
  }
}
