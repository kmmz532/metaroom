import { GLOW_MAX_SECONDS, addGlowTime } from '../night-hotel/api/glowstick.js';
import { createShojiPlan, ROOM_COUNT, CHECKPOINTS, HARD_CHECKPOINTS, canBlackoutRoom } from '../../rooms/which-shoji/layout.js';
import { createShojiSpatialMap } from '../../rooms/which-shoji/spatial.js';
import { DISPLAY_POT_SLOT, hasDisplayPot } from '../../rooms/which-shoji/display-pot.js';
import { HORROR_DIFFICULTIES, horrorTiming, wrongDoorPenalty } from '../night-hotel/api/difficulty.js';

const PASSING = 2.6;
export const LANTERN_SECONDS = 35;
const ITEMS = ['charm', 'herb', 'talisman', 'lantern'];
export const shojiCheckpoints = difficulty => difficulty === 'hard' ? HARD_CHECKPOINTS : CHECKPOINTS;
export const encounterTimes = Object.freeze({ warning: horrorTiming.classic.warning, passing: PASSING, gap: horrorTiming.classic.repeatWarning, chase: 12 });

// The run owns gameplay decisions. Meshes and controls only reflect its state.
export function createShojiRun(seed, start = 0, difficulty = 'classic', random = Math.random) {
  const plan = createShojiPlan(seed);
  let annexes;
  const displayPot = (room, index) => index === DISPLAY_POT_SLOT && plan[room]?.name === 'gallery' &&
    hasDisplayPot(plan[room], (annexes ??= createShojiSpatialMap(plan).annexes)[room]);
  difficulty = HORROR_DIFFICULTIES.includes(difficulty) ? difficulty : 'classic';
  const hard = difficulty === 'hard', timing = horrorTiming[difficulty], checkpoints = shojiCheckpoints(difficulty);
  start = Number.isInteger(start) && start >= 0 && start < ROOM_COUNT ? start : 0;
  let next = start, mistakes = 0, complete = false, failure = null, encounter = null, step = 0;
  let survived = 0, keys = 0, elapsed = 0, still = 0, cooldown = 0, checkpoint = start;
  const inventory = [];
  const bags = new Map();
  const eliminated = new Map(), lanterns = new Map(), stowedLanterns = new Set(), glowsticks = new Map();
  const bagFor = id => {
    if (id === 'local') return inventory;
    if (!bags.has(id)) bags.set(id, []);
    return bags.get(id);
  };
  let wards = 0, penalty = null, firstDoor = null;
  const visited = new Set(), searched = new Map(), openedContainers = new Map(), keyRooms = new Set(), wrongs = new Map(), cursed = new Set();
  const brokenPots = new Set(), brokenDisplayPots = new Set(), charmsTaken = new Set(), blackouts = new Set(), dimmed = new Map();
  const startEncounter = (room, kind) => {
    still = 0;
    encounter = { room, kind, phase: 'warning', time: 0, pass: 0, duration: kind === 'chase' ? 2.5 : timing.warning };
  };
  const finishEncounter = () => { encounter = null; survived++; };
  const phase = (name, duration, pass = encounter.pass) => {
    encounter = { ...encounter, phase: name, duration, pass, time: 0 };
  };
  function searchItem(room, index) {
    if (displayPot(room, index)) {
      const roll = ((seed >>> 0) + room + 1) % 4;
      return roll === 0 ? 'talisman' : roll === 1 ? 'lantern' : hard && room % 2 === 0 ? 'herb' : room >= 3 && ((seed >>> 0) + room + index) % 8 >= 4 ? 'glowstick' : 'charm';
    }
    if (!plan[room] || plan[room].keySlot !== index) return 'empty';
    if (!plan[room].loot) return plan[room].mode === 'key' ? 'key' : 'empty';
    const roll = ((seed >>> 0) + room) % 4;
    return roll === 0 ? 'talisman' : roll === 1 ? 'lantern' : hard && room % 2 === 0 ? 'herb' : room >= 3 && ((seed >>> 0) + room + index) % 8 >= 4 ? 'glowstick' : 'charm';
  }
  function visit(room) {
    if (failure || complete || room !== next || !plan[room] || visited.has(room) || encounter) return;
    visited.add(room);
    if (checkpoints.includes(room + 1)) checkpoint = room;
    if (plan[room].threat) startEncounter(room, plan[room].threat);
    else if (plan[room].unease) dimmed.set(room, 3.2);
  }
  function fail(reason) {
    if (inventory.includes('charm')) {
      inventory.splice(inventory.indexOf('charm'), 1); wards++; encounter = null;
      return false;
    }
    lanterns.delete('local'); stowedLanterns.delete('local'); glowsticks.delete('local');
    failure = Object.freeze({ room: encounter?.room ?? next, reason });
    encounter = null;
    return true;
  }
  function eliminate(id, reason, room = next) {
      if (eliminated.has(id) || complete || typeof id !== 'string' || typeof reason !== 'string') return false;
      const bag = bagFor(id);
      const ward = bag.indexOf('charm');
      if (ward >= 0) { bag.splice(ward, 1); wards++; return false; }
      eliminated.set(id, { room, reason });
      lanterns.delete(id); stowedLanterns.delete(id); glowsticks.delete(id);
      return true;
  }
  function passes(e) {
    if (e.kind === 'listener') return 1;
    const base = e.kind === 'echo' ? 2 : 1;
    return hard ? Math.max(base, e.room >= 80 ? 3 : e.room >= 40 ? 2 : 1) : base;
  }
  // Only what passes with time. Nothing is decided here.
  function advanceClocks(dt) {
    elapsed += dt; cooldown = Math.max(0, cooldown - dt);
    for (const [id, remaining] of lanterns) {
      if (stowedLanterns.has(id)) continue;
      if (remaining <= dt) { lanterns.delete(id); stowedLanterns.delete(id); } else lanterns.set(id, remaining - dt);
    }
    for (const [id, remaining] of glowsticks) {
      if (remaining <= dt) glowsticks.delete(id); else glowsticks.set(id, remaining - dt);
    }
    for (const [index, remaining] of dimmed) {
      if (remaining <= dt) dimmed.delete(index); else dimmed.set(index, remaining - dt);
    }
  }
  function tick(dt, { room, hidden = false, speed = 0, progress = 0, cooperative = false, rear = room } = {}) {
    if (failure || complete || !Number.isFinite(dt) || dt <= 0) return;
    advanceClocks(dt);
    if (encounter?.kind === 'chase' && room > encounter.room && next > encounter.room) {
      const continuous = room === encounter.room + 1 && plan[room]?.threat === 'chase';
      finishEncounter();
      if (continuous) {
        visited.add(room);
        startEncounter(room, 'chase');
        phase('chase', hard ? 10 : 12);
      }
    }
    visit(room);
    if (!encounter) return;
    const e = encounter;
    const here = room === e.room;
    still = here && speed < .10 ? still + dt : 0;
    e.time = Math.min(e.duration, e.time + dt);
    if (e.phase === 'warning' || e.phase === 'gap') {
      if (e.time < e.duration) return;
      if (e.kind === 'chase') { phase('chase', hard ? 10 : 12); return; }
      // Staying behind is no shelter: the presence starts in the rearmost member's room.
      const from = cooperative && Number.isInteger(rear) ? Math.max(start, Math.min(e.room, rear)) : e.room;
      phase('passing', PASSING * (1 + .5 * (e.room - from)));
      encounter.from = from;
      return;
    }
    if (e.phase === 'chase') {
      const chaser = -.24 + 1.24 * (e.time / e.duration);
      if (!cooperative && (!here || progress < chaser + .06 || e.time >= e.duration)) fail('chase');
      else if (cooperative && e.time >= e.duration) finishEncounter();
      return;
    }
    if (!cooperative && (!here || (e.kind === 'listener' ? !hidden && still < .60 : !hidden))) { fail(e.kind); return; }
    if (e.time >= e.duration) {
      if (e.pass + 1 < passes(e)) phase('gap', timing.repeatWarning, e.pass + 1);
      else finishEncounter();
    }
  }
  const canInteractRoom = room => Number.isInteger(room) && (room === next || visited.has(room));
  function canOpen(room) {
    return !failure && !complete && room === next && cooldown <= 0 &&
      (!encounter || encounter.kind === 'chase' && encounter.phase === 'chase');
  }
  function isSelected(room, door) {
    return room === next && plan[room]?.rule === 'sequence' && plan[room].order.slice(0, step).includes(plan[room].crests[door]);
  }
  function wrong(room, id = 'local', cooperative = false) {
    mistakes++; step = 0; penalty = 'delay';
    // No lethal surprises in the tutorial or at recovery checkpoints.
    const protectedRoom = room <= 2 || checkpoints.includes(room + 1);
    cooldown = encounter?.kind === 'chase' ? 1 : 2.2;
    dimmed.set(room, 6);
    const count = (wrongs.get(room) ?? 0) + 1;
    wrongs.set(room, count);
    if (hard && !protectedRoom) {
      penalty = wrongDoorPenalty(random());
      if (penalty === 'eliminated' && !(cooperative ? eliminate(id, 'wrong-door', room) : fail('wrong-door'))) penalty = 'warded';
      if (penalty === 'blackout') {
        if (canBlackoutRoom(plan[room], room)) blackouts.add(room);
        else penalty = 'delay';
      }
    } else if (count >= 2 && !encounter && !protectedRoom && !cursed.has(room)) {
      cursed.add(room); startEncounter(room, 'listener');
    }
    return 'wrong';
  }
  return {
    seed: seed >>> 0, plan, start, difficulty,
    snapshot() {
      return { seed: seed >>> 0, start, difficulty, next, firstDoor, mistakes, complete, failure, encounter: encounter && { ...encounter }, step, survived, keys, elapsed, checkpoint, inventory: inventory.slice(), bags: [...bags].map(([id, items]) => [id, items.slice()]), eliminated: [...eliminated], lanterns: [...lanterns], stowedLanterns: [...stowedLanterns], glowsticks: [...glowsticks], wards, penalty, visited: [...visited], searched: [...searched].map(([room, slots]) => [room, [...slots]]), openedContainers: [...openedContainers].map(([room, slots]) => [room, [...slots]]), keyRooms: [...keyRooms], charmsTaken: [...charmsTaken], brokenPots: [...brokenPots], brokenDisplayPots: [...brokenDisplayPots], blackouts: [...blackouts], dimmed: [...dimmed], cooldown, still, wrongs: [...wrongs], cursed: [...cursed] };
    },
    applySnapshot(state) {
      if (!state || state.seed !== (seed >>> 0) || state.start !== start || state.difficulty !== difficulty || !Number.isInteger(state.next) || state.next < start || state.next > ROOM_COUNT) return false;
      const arrays = ['inventory', 'visited', 'searched', 'keyRooms', 'charmsTaken', 'blackouts', 'dimmed', 'wrongs', 'cursed'];
      if (arrays.some(key => !Array.isArray(state[key])) || state.inventory.length > 4 || state.inventory.some(item => !ITEMS.includes(item))) return false;
      if (state.openedContainers !== undefined && (!Array.isArray(state.openedContainers) ||
          state.openedContainers.some(pair => !Array.isArray(pair) || pair.length !== 2 || !Number.isInteger(pair[0]) ||
            (plan[pair[0]]?.mode !== 'key' && !plan[pair[0]]?.loot) || !Array.isArray(pair[1]) ||
            pair[1].some(slot => !Number.isInteger(slot) || slot < 0 || slot > 2)))) return false;
      if (state.brokenPots !== undefined && (!Array.isArray(state.brokenPots) || state.brokenPots.some(room => !Number.isInteger(room) || !plan[room]?.loot))) return false;
      if (state.brokenDisplayPots !== undefined && (!Array.isArray(state.brokenDisplayPots) || state.brokenDisplayPots.some(room => !Number.isInteger(room) || !displayPot(room, DISPLAY_POT_SLOT)))) return false;
      if (state.bags !== undefined && (!Array.isArray(state.bags) || state.bags.some(pair => !Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || !Array.isArray(pair[1]) || pair[1].length > 4 || pair[1].some(item => !ITEMS.includes(item))))) return false;
      if (state.eliminated !== undefined && (!Array.isArray(state.eliminated) || state.eliminated.some(pair => !Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || !pair[1] || !Number.isInteger(pair[1].room) || typeof pair[1].reason !== 'string'))) return false;
      if (state.lanterns !== undefined && (!Array.isArray(state.lanterns) ||
          state.lanterns.some(pair => !Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' ||
            !Number.isFinite(pair[1]) || pair[1] <= 0 || pair[1] > LANTERN_SECONDS))) return false;
      if (state.stowedLanterns !== undefined && (!Array.isArray(state.stowedLanterns) ||
          state.stowedLanterns.some(id => typeof id !== 'string' || !state.lanterns?.some(pair => pair[0] === id)))) return false;
      if (state.glowsticks !== undefined && (!Array.isArray(state.glowsticks) ||
          state.glowsticks.some(pair => !Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' ||
            !Number.isFinite(pair[1]) || pair[1] <= 0 || pair[1] > GLOW_MAX_SECONDS))) return false;
      const numbers = ['mistakes', 'step', 'survived', 'keys', 'elapsed', 'checkpoint', 'wards', 'cooldown', 'still'];
      if (numbers.some(key => !Number.isFinite(state[key]) || state[key] < 0)) return false;
      if (['searched', 'dimmed', 'wrongs'].some(key => state[key].some(pair => !Array.isArray(pair) || pair.length !== 2)) || state.searched.some(pair => !Array.isArray(pair[1]))) return false;
      ({ next, mistakes, complete, failure, step, survived, keys, elapsed, checkpoint, wards, penalty, cooldown, still } = state);
      encounter = state.encounter ? { ...state.encounter } : null;
      firstDoor = Number.isInteger(state.firstDoor) ? state.firstDoor : null;
      inventory.splice(0, inventory.length, ...state.inventory);
      eliminated.clear();
      for (const [id, cause] of state.eliminated ?? []) eliminated.set(id, { ...cause });
      lanterns.clear();
      for (const [id, seconds] of state.lanterns ?? []) lanterns.set(id, seconds);
      stowedLanterns.clear();
      for (const id of state.stowedLanterns ?? []) stowedLanterns.add(id);
      glowsticks.clear();
      for (const [id, seconds] of state.glowsticks ?? []) glowsticks.set(id, seconds);
      bags.clear();
      for (const [id, items] of state.bags ?? []) bags.set(id, items.slice());
      for (const [target, values] of [[visited,state.visited],[keyRooms,state.keyRooms],[charmsTaken,state.charmsTaken],[brokenPots,state.brokenPots ?? []],[brokenDisplayPots,state.brokenDisplayPots ?? []],[blackouts,state.blackouts],[cursed,state.cursed]]) { target.clear(); for (const value of values) target.add(value); }
      for (const [target, values] of [[searched,state.searched.map(([room,slots]) => [room,new Set(slots)])],[openedContainers,(state.openedContainers ?? []).map(([room,slots]) => [room,new Set(slots)])],[dimmed,state.dimmed],[wrongs,state.wrongs]]) { target.clear(); for (const [key,value] of values) target.set(key,value); }
      return true;
    },
    // The door of room 001 that was opened; the others stay shut.
    get firstDoor() { return firstDoor; },
    get next() { return next; }, get mistakes() { return mistakes; }, get penalty() { return penalty; },
    get ready() { return !failure && next === plan.length && !encounter; },
    get complete() { return complete; }, get failure() { return failure; },
    get encounter() { return encounter; }, get checkpoint() { return checkpoint; },
    get survived() { return survived; }, get keys() { return keys; }, get elapsed() { return elapsed; },
    get inventory() { return inventory.slice(); },
    get charm() { return inventory.includes('charm'); }, get wards() { return wards; },
    sequenceStep(room) { return room === next ? step : 0; },
    isSelected, visit, tick, canOpen,
    // Moves the clocks of a received run forward, up to the next decision of its host.
    advance(dt) {
      if (failure || complete || !(dt > 0)) return;
      advanceClocks(dt);
      if (encounter) encounter = { ...encounter, time: Math.min(encounter.duration, encounter.time + dt) };
    },
    get fallen() { return eliminated.size; },
    canInteractRoom,
    isDimmed(room) { return dimmed.has(room); },
    isBlackout(room) { return blackouts.has(room); },
    restoreLight(room) {
      if (failure || complete || (encounter && encounter.kind !== 'chase') || !canInteractRoom(room) || !blackouts.has(room)) return false;
      blackouts.delete(room); dimmed.delete(room); return true;
    },
    charmTaken(room) { return charmsTaken.has(room); },
    failureFor(id = 'local') { return eliminated.get(id) ?? (id === 'local' ? failure : null); },
    eliminate,
    revive(id) { return eliminated.delete(id); },
    failParty(reason = 'chase') { failure = Object.freeze({ room: encounter?.room ?? next, reason }); encounter = null; },
    glowFor(id = 'local') { return failure || complete || eliminated.has(id) ? 0 : glowsticks.get(id) ?? 0; },
    lanternFor(id = 'local') { return failure || complete || eliminated.has(id) ? 0 : lanterns.get(id) ?? 0; },
    lanternHeld(id = 'local') { return !failure && !complete && !eliminated.has(id) && lanterns.has(id) && !stowedLanterns.has(id); },
    toggleLantern(id = 'local') {
      if (failure || complete || eliminated.has(id)) return false;
      if (!lanterns.has(id)) return this.useItem(bagFor(id).indexOf('lantern'), () => false, id);
      if (stowedLanterns.has(id)) stowedLanterns.delete(id); else stowedLanterns.add(id);
      return true;
    },
    inventoryFor(id = 'local') { return bagFor(id).slice(); },
    collectCharm(room, id = 'local') {
      const inventory = bagFor(id);
      if (eliminated.has(id) || failure || complete || encounter || !canInteractRoom(room) || !plan[room]?.amulet || inventory.length + Number(lanterns.has(id)) >= 4 || charmsTaken.has(room)) return false;
      inventory.push('charm'); charmsTaken.add(room); return true;
    },
    talismanUnavailableReason(room = next) {
      if (!encounter) return 'no-encounter';
      if (encounter.kind === 'chase') return 'chase';
      if (encounter.room !== room) return 'other-room';
      return null;
    },
    useItem(index, recover, id = 'local', room = next) {
      const inventory = bagFor(id), item = inventory[index];
      if (eliminated.has(id) || failure || complete) return false;
      if (item === 'herb') {
        if (!recover(40)) return false;
      } else if (item === 'talisman') {
        // An active defense, not a spare life. It does not stop the pursuer.
        if (this.talismanUnavailableReason(room)) return false;
        finishEncounter();
      } else if (item === 'lantern') {
        if (lanterns.has(id)) return false;
        lanterns.set(id, LANTERN_SECONDS); stowedLanterns.delete(id);
      } else return false;
      inventory.splice(index, 1); return true;
    },
    discardItem(index, id = 'local') {
      const inventory = bagFor(id);
      if (eliminated.has(id) || failure || complete || !Number.isInteger(index) || index < 0 || index >= inventory.length) return false;
      inventory.splice(index, 1); return true;
    },
    hasKey(room) { return keyRooms.has(room); },
    // Only loose supplies are visually exposed. Hidden keys remain secret until searched.
    visibleSupply(room, index) {
      return (displayPot(room, index) ? brokenDisplayPots.has(room) : plan[room]?.loot && plan[room].keySlot === index) && !searched.get(room)?.has(index) ? searchItem(room, index) : null;
    },
    // An opened container is shared separately from the collected contents.
    // A previously collected slot also counts as open for older snapshots.
    containerOpened(room, index) {
      return Boolean(openedContainers.get(room)?.has(index) || searched.get(room)?.has(index));
    },
    revealedItem(room, index) {
      return openedContainers.get(room)?.has(index) && !searched.get(room)?.has(index) ? searchItem(room, index) : null;
    },
    openContainer(room, index, id = 'local') {
      if (eliminated.has(id) || failure || complete || !canInteractRoom(room) ||
          (plan[room]?.mode !== 'key' && !plan[room]?.loot) || !Number.isInteger(index) || index < 0 || index > 2 ||
          openedContainers.get(room)?.has(index) || searched.get(room)?.has(index)) return null;
      visit(room);
      if (encounter) return null;
      if (!openedContainers.has(room)) openedContainers.set(room, new Set());
      openedContainers.get(room).add(index);
      if (searchItem(room, index) === 'empty') {
        if (!searched.has(room)) searched.set(room, new Set());
        searched.get(room).add(index);
        return 'empty';
      }
      return 'opened';
    },
    potBroken(room, index) { return displayPot(room, index) ? brokenDisplayPots.has(room) : plan[room]?.keySlot === index && brokenPots.has(room); },
    breakPot(room, index, id = 'local') {
      const display = displayPot(room, index);
      const broken = display ? brokenDisplayPots : brokenPots;
      if (eliminated.has(id) || failure || complete || !canInteractRoom(room) || (!display && (!plan[room]?.loot || plan[room].keySlot !== index)) ||
          searched.get(room)?.has(index) || broken.has(room)) return false;
      visit(room);
      if (encounter) return false;
      broken.add(room);
      return true;
    },
    searched(room, index) { return searched.get(room)?.has(index) ?? false; },
    search(room, index, id = 'local', requireOpen = false) {
      const inventory = bagFor(id);
      const display = displayPot(room, index);
      if (eliminated.has(id) || failure || complete || !canInteractRoom(room) || (display ? !brokenDisplayPots.has(room) :
          (plan[room]?.mode !== 'key' && !plan[room]?.loot) || !Number.isInteger(index) || index < 0 || index > 2) || requireOpen && !openedContainers.get(room)?.has(index)) return null;
      visit(room);
      if (encounter) return null;
      if (!searched.has(room)) searched.set(room, new Set());
      if (searched.get(room).has(index)) return null;
      const item = searchItem(room, index);
      if (item !== 'glowstick' && (display || plan[room].loot && plan[room].keySlot === index) && inventory.length + Number(lanterns.has(id)) >= 4) return 'full';
      searched.get(room).add(index);
      if (item === 'glowstick') { glowsticks.set(id, addGlowTime(glowsticks.get(id) ?? 0)); return item; }
      if (item === 'empty') return item;
      if (item !== 'key') {
        inventory.push(item); return item;
      }
      keyRooms.add(room); keys++; return 'key';
    },
    select(room, door, id = 'local', cooperative = false) {
      if (eliminated.has(id) || failure || complete || room !== next || !plan[room] || !Number.isInteger(door) || door < 0 || door >= plan[room].crests.length) return null;
      visit(room);
      if (!canOpen(room) || isSelected(room, door)) return null;
      if (plan[room].anyDoor) { firstDoor = door; step = 0; next++; return 'correct'; }
      const puzzle = plan[room], expected = puzzle.order[step];
      if (puzzle.crests[door] !== expected) return wrong(room, id, cooperative);
      if (puzzle.mode === 'key' && !keyRooms.has(room)) return 'locked';
      if (step + 1 < puzzle.order.length) { step++; return 'seal'; }
      step = 0; next++;
      return 'correct';
    },
    finish() {
      if (next !== plan.length || complete || failure || encounter) return false;
      complete = true;
      return true;
    }
  };
}
