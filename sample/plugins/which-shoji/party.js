import { presencePlace } from '../../rooms/which-shoji/layout.js';

// Seconds a member may lag behind the room of a chase.
const CHASE_GRACE = 2.5;

// One exposure per pass: a ward must not be consumed again on the next frame.
export function updateShojiParty(run, members, motion, dt, isHidden, spatial) {
  const e = run.encounter;
  for (const { id, position, action } of members) {
    if (!position || run.failureFor(id)) continue;
    const previous = motion.get(id);
    const still = previous && Math.hypot(position.x - previous.x, position.z - previous.z) <= .025
      ? previous.still + dt : 0;
    const hit = previous?.hit;
    const state = { x: position.x, z: position.z, still, hit };
    motion.set(id, state);
    if (!e) { state.hit = null; continue; }
    const room = spatial.roomAt(position);
    if (room < 0 || room > e.room) continue;
    const place = presencePlace(e);
    const reached = place.room === room && (e.pass % 2 ? place.fraction <= .75 : place.fraction >= .25);
    const exposed = e.phase === 'passing' && reached && !isHidden(room, position, action?.shojiCovered === true) && (e.kind !== 'listener' || still < .60) ||
      e.phase === 'chase' && (room < e.room ? e.time >= CHASE_GRACE : spatial.progress(room, position) < -.18 + 1.24 * e.time / e.duration);
    const key = e.room + ':' + e.kind + ':' + e.phase + ':' + e.pass;
    if (exposed && hit !== key) {
      state.hit = key;
      run.eliminate(id, e.kind, room);
    }
  }
}
