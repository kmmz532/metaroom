import { createShojiPlan, correctDoor, ROOM_COUNT } from '../../rooms/which-shoji/layout.js';

// Keep the authoritative local puzzle progression independent of the meshes.
export function createShojiRun(seed, start = 0) {
  const plan = createShojiPlan(seed);
  start = Number.isInteger(start) && start >= 0 && start < ROOM_COUNT ? start : 0;
  let next = start, mistakes = 0, complete = false;
  return {
    seed: seed >>> 0, plan, start,
    get next() { return next; },
    get mistakes() { return mistakes; },
    get ready() { return next === plan.length; },
    get complete() { return complete; },
    select(room, door) {
      if (complete || room !== next || !plan[room] || !Number.isInteger(door) || door < 0 || door >= plan[room].crests.length) return null;
      if (!correctDoor(plan[room], door)) {
        mistakes++;
        return 'wrong';
      }
      next++;
      return 'correct';
    },
    finish() {
      if (next !== plan.length || complete) return false;
      complete = true;
      return true;
    }
  };
}
