import { createShojiPlan, correctDoor, ROOM_COUNT, CHECKPOINTS } from '../../rooms/which-shoji/layout.js';

const WARNING = 7, PASSING = 2.6, GAP = 3, CHASE_SECONDS = 12;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const times = Object.freeze({ warning: WARNING, passing: PASSING, gap: GAP, chase: CHASE_SECONDS });
export const encounterTimes = times;

// The run owns every gameplay decision. Meshes and controls only reflect its state.
export function createShojiRun(seed, start = 0) {
  const plan = createShojiPlan(seed);
  start = Number.isInteger(start) && start >= 0 && start < ROOM_COUNT ? start : 0;
  let next = start, mistakes = 0, complete = false, failure = null, encounter = null;
  let survived = 0, keys = 0, elapsed = 0, still = 0, cooldown = 0, checkpoint = start;
  const visited = new Set(), searched = new Map(), keyRooms = new Set(), wrongs = new Map(), cursed = new Set();
  const startEncounter = (room, kind) => {
    still = 0;
    encounter = { room, kind, phase: 'warning', time: 0, pass: 0, duration: kind === 'chase' ? 2.5 : WARNING };
  };
  const finishEncounter = () => { encounter = null; survived++; };
  const phase = (name, duration, pass = encounter.pass) => {
    encounter = { ...encounter, phase: name, duration, pass, time: 0 };
  };
  function visit(room) {
    if (failure || complete || room !== next || !plan[room] || visited.has(room) || encounter) return;
    visited.add(room);
    if (CHECKPOINTS.includes(room + 1)) checkpoint = room;
    if (plan[room].threat) startEncounter(room, plan[room].threat);
  }
  function fail(reason) {
    failure = Object.freeze({ room: encounter?.room ?? next, reason });
    encounter = null;
  }
  function tick(dt, { room, hidden = false, speed = 0, progress = 0 } = {}) {
    if (failure || complete || !Number.isFinite(dt) || dt <= 0) return;
    elapsed += dt; cooldown = Math.max(0, cooldown - dt);
    if (encounter?.kind === 'chase' && room > encounter.room && next > encounter.room) finishEncounter();
    visit(room);
    if (!encounter) return;
    const e = encounter;
    const here = room === e.room;
    still = here && speed < .10 ? still + dt : 0;
    e.time = Math.min(e.duration, e.time + dt);
    if (e.phase === 'warning' || e.phase === 'gap') {
      if (e.time >= e.duration) phase(e.kind === 'chase' ? 'chase' : 'passing', e.kind === 'chase' ? CHASE_SECONDS : PASSING);
      return;
    }
    if (e.phase === 'chase') {
      // The mask advances from the entry. Backtracking or staying behind it is fatal.
      const chaser = -.24 + 1.24 * (e.time / CHASE_SECONDS);
      if (!here || progress < chaser + .06 || e.time >= e.duration) fail('chase');
      return;
    }
    if (!here || (e.kind === 'listener' ? !hidden && still < .60 : !hidden)) { fail(e.kind); return; }
    if (e.time >= e.duration) {
      if (e.kind === 'echo' && e.pass === 0) phase('gap', GAP, 1);
      else finishEncounter();
    }
  }
  function canOpen(room) {
    return !failure && !complete && room === next && cooldown <= 0 &&
      (!encounter || encounter.kind === 'chase' && encounter.phase === 'chase');
  }
  return {
    seed: seed >>> 0, plan, start,
    get next() { return next; }, get mistakes() { return mistakes; },
    get ready() { return !failure && next === plan.length && !encounter; },
    get complete() { return complete; }, get failure() { return failure; },
    get encounter() { return encounter; }, get checkpoint() { return checkpoint; },
    get survived() { return survived; }, get keys() { return keys; }, get elapsed() { return elapsed; },
    visit, tick, canOpen,
    hasKey(room) { return keyRooms.has(room); },
    searched(room, index) { return searched.get(room)?.has(index) ?? false; },
    search(room, index) {
      if (failure || complete || room !== next || plan[room]?.mode !== 'key' ||
          !Number.isInteger(index) || index < 0 || index > 2) return null;
      visit(room);
      if (encounter || keyRooms.has(room)) return null;
      if (!searched.has(room)) searched.set(room, new Set());
      if (searched.get(room).has(index)) return null;
      searched.get(room).add(index);
      if (plan[room].keySlot !== index) return 'empty';
      keyRooms.add(room); keys++; return 'key';
    },
    select(room, door) {
      if (failure || complete || room !== next || !plan[room] || !Number.isInteger(door) || door < 0 || door >= plan[room].crests.length) return null;
      visit(room);
      if (!canOpen(room)) return null;
      if (!correctDoor(plan[room], door)) {
        mistakes++; cooldown = 1;
        const count = (wrongs.get(room) ?? 0) + 1;
        wrongs.set(room, count);
        if (count >= 2 && !encounter && room > 2 && !CHECKPOINTS.includes(room + 1) && !cursed.has(room)) {
          cursed.add(room); startEncounter(room, 'listener');
        }
        return 'wrong';
      }
      if (plan[room].mode === 'key' && !keyRooms.has(room)) return 'locked';
      next++;
      return 'correct';
    },
    finish() {
      if (next !== plan.length || complete || failure || encounter) return false;
      complete = true;
      return true;
    }
  };
}
