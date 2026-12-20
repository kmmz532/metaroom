import { potParams } from '../../rooms/which-shoji/breakable-pot.js';
import { searchInteraction, searchNode } from '../../rooms/which-shoji/container-contents.js';
import { reachParams } from '../night-hotel/animation.js';
import { POT_READY } from '../../rooms/which-shoji/pot-motion.js';
import { createStamina } from '../night-hotel/api/stamina.js';
import { requiresCover, shojiShelterContains } from '../../rooms/which-shoji/shelter-layout.js';
import { fearAction, fearLevel } from '../night-hotel/api/fear-state.js';
import { closetMotionFrame, fabricMotionFrame } from './shelter-motion.js';
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { ROOM_COUNT, SHOJI_AREA } from '../../rooms/which-shoji/layout.js';

// Without an order, seconds given to the people to open the next door themselves.
const HELP_DELAY = 10;

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Translate a Shoji encounter to the shared horror presentation phases.
// Nearby companions hear a warning, but distant party members stay calm.
export function shojiHorrorPhase(run, down = false) {
  if (down || run?.failure) return 'failed';
  if (run?.complete) return 'complete';
  const e = run?.encounter;
  if (e?.kind === 'chase' && e.phase === 'warning') return 'chase-intro';
  return e?.phase === 'gap' ? 'rebound' : e?.phase ?? 'safe';
}

export function shojiFearPhase(run, room, down = false, startled = false) {
  if (down || run?.failure || run?.complete) return shojiHorrorPhase(run, down);
  const e = run?.encounter;
  if (e && Math.abs(e.room - room) <= 1) return shojiHorrorPhase(run);
  return startled ? 'warning' : 'safe';
}

// Read the same clues and numbered doors that are displayed to players.
export function shojiDoorChoice(plan, step) {
  if (plan.rule === 'sequence') return plan.crests.indexOf(plan.clues[step]);
  if (plan.mode === 'puzzle' && plan.rule === 'missing') return plan.crests.findIndex(crest => !plan.clues.includes(crest));
  return plan.crests.indexOf(plan.mode === 'puzzle' ? plan.clues[0] : plan.clue);
}

export function createShojiCompanion({ session, world, paused, join, leave, partyId, act, reachable, shelterAvailable = () => true }) {
  const { roomAt: locate, contains, spawn } = world;
  let previousRun, bodyRecord, down = false, crouched = false, allowLow = false, busy = false, hiding = null, gesture = null, helpRoom = -1, helpTime = 0;
  const stamina = createStamina();
  let shelterMotion = null;
  let exploration = null, threatMemory = null, threatAge = 0;
  let sprinting = false;
  const discovered = new Set(), knownShelters = new Set(), knownClues = new Map(), knownDoors = new Map(), knownExits = new Map(), knownLamps = new Set(), knownCharms = new Set();
  const closest = (items, at, room, filter = () => true) => items.filter(item => item.room === room && filter(item))
    .sort((a, b) => distance(a.target, at) - distance(b.target, at))[0];
  const canSee = (run, body, target) => {
    if (!target || !body || !contains(body.position)) return false;
    if (run.difficulty !== 'hard') return true;
    const at = body.position, room = locate(at);
    const dx = target.x - at.x, dz = target.z - at.z, range = Math.hypot(dx, dz);
    const limit = (run.isDimmed(room) || run.isBlackout(room)) && !run.lanternFor(body.id) ? 1.8 : 4.5;
    return range <= limit && (range < .65 || Math.sin(body.heading) * dx + Math.cos(body.heading) * dz >= range * .35) && reachable(at, target, limit);
  };
  // Warning sounds are audible nearby; moving apparitions also have a physical location.
  const perceive = (run, body) => {
    const e = run?.encounter;
    if (!e || run.difficulty !== 'hard') return e;
    if (!body || !contains(body.position)) return null;
    const at = body.position, room = locate(at);
    if (['warning', 'gap'].includes(e.phase) && Math.abs(e.room - room) <= 1) return e;
    const target = world.threatPosition?.();
    if (!target) return e.kind === 'listener' && e.room === room ? e : null;
    const visible = canSee(run, body, target);
    const audible = distance(at, target) <= 3 && reachable(at, target, 3);
    return visible || audible ? e : null;
  };
  // Keep conversation and action availability on the same sensory information
  // as movement. A remembered encounter does not expose its new phase or timer.
  const perceivedThreat = run => run?.difficulty !== 'hard' ? run?.encounter :
    previousRun === run && !down ? perceive(run, bodyRecord) ?? threatMemory : null;
  const reset = () => { threatMemory = null; threatAge = 0; exploration = null; stamina.reset(); sprinting = false; discovered.clear(); knownShelters.clear(); knownClues.clear(); knownDoors.clear(); knownExits.clear(); knownLamps.clear(); knownCharms.clear(); previousRun = null; bodyRecord = null; down = crouched = allowLow = busy = false; hiding = gesture = shelterMotion = null; helpRoom = -1; helpTime = 0; };
  return {
    active() { const on = Boolean(session()); if (!on) reset(); return on; },
    paused,
    calm: () => { const run = session(); return Boolean(run && !perceivedThreat(run)); },
    world: () => {
      const at = bodyRecord?.position;
      // Only nearby connected rooms are needed by the pathfinder.
      const index = contains(at) && !down ? locate(at) : Math.min(ROOM_COUNT, session()?.next ?? 0);
      return { boxes: () => world.colliders(allowLow), bounds: world.nearBounds(index) };
    },
    leave(id) { leave(id); reset(); },
    progress(id) {
      const run = session();
      if (!run) return null;
      const room = run.next;
      const encounter = perceivedThreat(run);
      return { room, phase: run.complete ? 'complete' : encounter?.phase ?? 'safe',
        danger: Boolean(encounter), terminal: Boolean(run.failure || run.complete), down: Boolean(run.failureFor(id)), busy,
        hidden: Boolean(bodyRecord && world.isHidden(locate(bodyRecord.position), bodyRecord.position, bodyRecord.action?.shojiCovered === true)),
        ready: !run.isBlackout(room) && (run.plan[room]?.mode !== 'key' || run.hasKey(room)) };
    },
    situation() {
      const run = session();
      if (!run) return [];
      const hard = run.difficulty === 'hard';
      if (hard && (previousRun !== run || !bodyRecord || !contains(bodyRecord.position))) return [];
      const room = hard ? locate(bodyRecord.position) : run.next;
      const facts = [['sample.shoji.objective.passage']];
      if (run.isBlackout(room)) facts[0] = ['sample.shoji.objective.blackout'];
      else if (run.plan[room]?.mode === 'key' && !run.hasKey(room)) facts[0] = ['sample.shoji.objective.key'];
      const encounter = perceivedThreat(run);
      if (encounter) facts.push(['sample.shoji.encounter.' + encounter.kind + '.' + encounter.phase,
        hard ? { time: '?' } : { time: Math.ceil(encounter.duration - encounter.time) }]);
      return [['hotel.ai.room', { number: Math.min(ROOM_COUNT, room + 1), count: ROOM_COUNT }], ...facts];
    },
    update(body, order, dt, { auto = false, people = [] } = {}) {
      const run = session(), at = body.position;
      const room = locate(at);
      const hard = run?.difficulty === 'hard';
      const sensed = perceive(run, body);
      const observed = sensed ?? (hard && previousRun === run && !down ? threatMemory : null);
      const startled = world.doors.some(door => door.room === room && door.timeout > 0 && (!hard || canSee(run, body, door.target))) || Boolean(run?.isDimmed(room) && (hard || run.plan[room]?.unease));
      const fearRun = hard ? { encounter: observed, failure: run.failure, complete: run.complete } : run;
      const level = contains(at) ? fearLevel(shojiFearPhase(fearRun, room, Boolean(run?.failureFor(body.id)), startled)) : 0;
      if (gesture && ((gesture.time -= dt) <= 0 || previousRun !== run || gesture.room !== room || observed && gesture.hold)) gesture = null;
      const base = {
        order, say: [], action: { area: SHOJI_AREA, ...fearAction(level), ...(gesture && { id: gesture.id ?? 'hotel-reach', params: gesture.params }) },
        // Respect the same expression preference as the hotel companion.
        present: (shown, { expressive }) => { if (!expressive) Object.assign(shown, fearAction(0)); }
      };
      crouched = allowLow = busy = false;
      if (!run || run.failure || run.complete) return { ...base, visible: false };
      const entering = previousRun !== run;
      if (entering) { threatMemory = null; threatAge = 0; exploration = null; stamina.reset(); sprinting = false; }
      if (run.difficulty === 'hard') { stamina.tick(dt); stamina.speed(dt, sprinting); }
      sprinting = false;
      if (entering) { discovered.clear(); knownShelters.clear(); knownClues.clear(); knownDoors.clear(); knownExits.clear(); knownLamps.clear(); knownCharms.clear(); }
      previousRun = run;
      bodyRecord = body;
      join(body.id);
      if (run.failureFor(body.id)) { threatMemory = null; threatAge = 0; down = true; hiding = shelterMotion = null; return { ...base, visible: false }; }
      const friend = people.find(p => contains(p.position) && !run.failureFor(partyId(p.id)));
      if (entering || down || !contains(at)) {
        const anchor = down ? spawn(run.checkpoint) : friend?.position ?? spawn(run.next);
        if (down) { stamina.reset(); sprinting = false; exploration = null; }
        down = false; hiding = shelterMotion = null;
        return { ...base, place: true, friend: { id: friend?.id, position: anchor, yaw: friend?.yaw ?? world.yaw(Math.min(ROOM_COUNT, run.next)) ?? Math.PI } };
      }
      // Nearby warnings are audible; distant encounters must not drive decisions.
      if (sensed) {
        threatMemory = { kind: sensed.kind, phase: sensed.phase, room: sensed.room };
        threatAge = 0;
      } else {
        threatAge += dt;
        if (threatAge >= 6) threatMemory = null;
      }
      const e = sensed ?? (run.difficulty === 'hard' ? threatMemory : null);
      const solo = !friend;
      const intent = patch => {
        const motion = { ...base, ...(friend && { friend }), busy: level > 0, ...patch };
        if (run.difficulty === 'hard') {
          sprinting = Boolean(motion.run && motion.goal && !stamina.spent && !stamina.exhausted);
          motion.run = sprinting;
          if (motion.goal && !motion.crouch) motion.moveSpeed = stamina.spent ? 2.15 : sprinting ? (stamina.value > 50 ? 4.2 : 3) : 1.6;
          motion.rescue = false;
          if (stamina.exhausted) {
            delete motion.goal; delete motion.fixed;
            motion.moveSpeed = 0;
            motion.busy = true;
            motion.action = { ...motion.action, ...stamina.action };
          }
        }
        busy = Boolean(motion.busy);
        return motion;
      };
      // Inventory use is allowed while the player is exhausted. Use only an
      // actual herb in the AI's own bag and apply the shared recovery amount.
      if (hard && stamina.value <= 60) {
        const slot = run.inventoryFor(body.id).indexOf('herb');
        if (slot >= 0 && act(body.id, 'use', room, slot, body)) {
          stamina.recover(40);
          return intent({ busy: true, ...(!shelterMotion && requiresCover(hiding) && shojiShelterContains(hiding, room, at, true) && {
            action: { ...base.action, shojiCovered: true, concealed: true }
          }) });
        }
      }
      // Exhaustion blocks interactions as well as movement until recovery.
      if (run.difficulty === 'hard' && stamina.exhausted) {
        busy = true;
        return intent({ busy: true, ...(!shelterMotion && requiresCover(hiding) && shojiShelterContains(hiding, room, at, true) && {
          action: { ...base.action, shojiCovered: true, concealed: true }
        }) });
      }
      const go = (goal, patch = {}) => intent({ goal, reach: .35, ...patch });
      const explore = (once = false) => {
        if (exploration?.room !== room || exploration.low !== allowLow || exploration.once !== once) {
          const bounds = world.nearBounds(room), origin = spawn(room);
          const points = [], obstacles = world.colliders(allowLow);
          const clear = p => !obstacles.some(b => p.x > b.minX - .3 && p.x < b.maxX + .3 && p.z > b.minZ - .3 && p.z < b.maxZ + .3);
          if (locate(origin) === room && clear(origin)) points.push(origin);
          for (let x = Math.ceil(bounds.minX); x < bounds.maxX; x += 1.5) {
            for (let z = Math.ceil(bounds.minZ); z < bounds.maxZ; z += 1.5) {
              const p = { x, z };
              if (locate(p) === room && clear(p)) points.push(p);
            }
          }
          exploration = { room, low: allowLow, once, points, visited: new Set(), blocked: new Map(), target: null, best: Infinity, stalled: 0, scan: 0, time: 0 };
        }
        const s = exploration;
        s.time += dt;
        if (!s.target) {
          let candidates = s.points.filter(p => !s.visited.has(p) && (s.blocked.get(p) ?? 0) <= s.time);
          if (!candidates.length && once) { exploration = null; return intent({ order: 'follow', busy: false }); }
          if (!candidates.length && s.visited.size) {
            s.visited.clear();
            candidates = s.points.filter(p => (s.blocked.get(p) ?? 0) <= s.time);
          }
          // Prefer nearby unobstructed exploration points before routing around furniture.
          const score = p => distance(p, at) + (reachable(at, p, 4.5) ? 0 : 4);
          s.target = candidates.map(p => ({ p, score: score(p) })).sort((a, b) => a.score - b.score)[0]?.p;
          s.best = Infinity; s.stalled = 0; s.scan = 0;
        }
        if (!s.target) return intent({ busy: true });
        const d = distance(at, s.target);
        if (d < .45) {
          s.scan += dt;
          const angle = s.scan * Math.PI * (e?.kind === 'chase' ? 2 : .5);
          if (s.scan >= (e?.kind === 'chase' ? 1 : 4)) { s.visited.add(s.target); s.target = null; }
          return intent({ busy: true, face: { x: at.x + Math.sin(angle), z: at.z + Math.cos(angle) } });
        }
        if (d < s.best - .1) { s.best = d; s.stalled = 0; }
        else s.stalled += dt;
        if (s.stalled >= (e?.kind === 'chase' ? 2 : 8)) { s.blocked.set(s.target, once ? Infinity : s.time + 20); s.target = null; return intent({ busy: true }); }
        return go(s.target, { busy: true, reach: .3, run: e?.kind === 'chase', crouch: crouched });
      };
      const perform = (kind, target, index = 0) => {
        if (!target) return intent({});
        busy = true;
        if (reachable(at, target.target, kind === 'door' ? 1.45 : kind === 'break' ? .4 : 1.25)) {
          const mistakes = run.mistakes;
          const done = act(body.id, kind, room, index, body);
          if (hard && kind === 'door' && run.mistakes > mistakes && run.penalty === 'fright') stamina.fright();
          if (done) {
            const searching = kind === 'openContainer' || kind === 'search';
            const mode = kind === 'search' || kind === 'charm' ? 'pickup' : 'reach';
            const node = searching ? searchNode(target, kind) : null;
            gesture = kind === 'break' ? { id: 'shoji-pot-throw', time: POT_READY, room, hold: true, params: potParams(target) } :
              { time: 1.1, room, hold: searching, params: node ? reachParams(node, mode) :
                { position: [target.target.x, searching ? .4 : 1, target.target.z], mode, prop: '' } };
          }
          return intent({ busy: true, face: target.target, order: done && order === 'open' && run.next !== room ? 'follow' : order });
        }
        return go(target.target, { busy: true, accept: p => reachable(p, target.target, kind === 'door' ? 1.45 : kind === 'break' ? .4 : 1.25) });
      };
      const shelterKey = spot => `${spot.room}:${spot.target.x}:${spot.target.z}`;
      const see = target => canSee(run, body, target);
      for (const spot of world.shelters ?? []) {
        if (spot.room !== room) continue;
        if (see(spot.target)) knownShelters.add(shelterKey(spot));
      }
      for (const clue of world.clueTargets?.(room) ?? []) {
        if (see(clue.target)) knownClues.set(`${room}:${clue.slot}`, clue.crest);
      }
      for (const door of world.doors) {
        if (door.room === room && door.target && see(door.target)) {
          knownDoors.set(`${room}:${door.index}`, door.crest);
          if (world.exitSign?.(door)) knownExits.set(room, door.index);
        }
      }
      for (const lamp of world.lamps ?? []) if (lamp.room === room && see(lamp.target)) knownLamps.add(room);
      for (const charm of world.charms ?? []) if (charm.room === room && see(charm.target)) knownCharms.add(room);
      const needShelter = (e && e.kind !== 'chase' && room <= e.room) || order === 'hide';
      // Play the same cover timeline for the AI. Only the settled pose is
      // concealed, and exiting reverses the movement before pathfinding.
      const animateShelter = () => {
        const motion = shelterMotion, spot = motion.spot;
        motion.elapsed += dt;
        const closet = spot.kind === 'closet';
        const frame = closet ? closetMotionFrame(motion.elapsed, motion.entering, reducedMotion.matches) :
          fabricMotionFrame(spot.kind, motion.elapsed, motion.entering, reducedMotion.matches);
        const yaw = spot.kind === 'futon' ? world.yaw(spot.room) :
          Math.atan2(spot.position.x - spot.target.x, spot.position.z - spot.target.z) + (closet && !motion.entering ? Math.PI : 0);
        const fixed = { x: spot.target.x + (spot.position.x - spot.target.x) * frame.travel,
          z: spot.target.z + (spot.position.z - spot.target.z) * frame.travel, yaw };
        const arrived = frame.done && distance(at, fixed) < .12;
        if (arrived) {
          shelterMotion = null;
          if (!motion.entering) hiding = null;
        }
        return intent({ busy: true, fixed, action: { ...base.action,
          ...(closet ? { shojiClosetOpen: frame.open } : { shojiFabric: frame }),
          ...(arrived && motion.entering ? { shojiCovered: true, concealed: true } : {}) } });
      };
      if (shelterMotion) return animateShelter();
      const covered = requiresCover(hiding) && shojiShelterContains(hiding, room, at, true);
      if (requiresCover(hiding) && !needShelter) {
        shelterMotion = { spot: hiding, entering: false, elapsed: 0 };
        return animateShelter();
      }
      if (needShelter) {
        if (covered) {
          busy = true;
          return intent({ fixed: { ...hiding.position, yaw: body.heading }, busy: true,
            action: { ...base.action, shojiCovered: true, concealed: true } });
        }
        // Listener reacts to movement. Do not run toward a passing spirit from behind.
        if (e?.kind === 'listener') return intent({ busy: true });
        if (world.isHidden(room, at)) { hiding = null; return intent({ busy: true }); }
        if (hiding && !shelterAvailable(hiding, body.id)) hiding = null;
        const shelter = hiding?.room === room ? hiding :
          closest(world.shelters, at, room, spot => shelterAvailable(spot, body.id) && (!hard || knownShelters.has(shelterKey(spot))));
        if (!shelter && e?.room === room && e.kind !== 'chase') {
          const slot = run.inventoryFor(body.id).indexOf('talisman');
          if (slot >= 0 && act(body.id, 'use', room, slot, body)) return intent({ busy: true });
        }
        if (!shelter) return hard ? explore() : e && room < e.room ? go(spawn(room + 1), { run: true, busy: true }) : intent({ busy: true });
        busy = true;
        if (hiding === shelter || reachable(at, shelter.target, .45)) {
          hiding = shelter;
          if (requiresCover(shelter)) {
            shelterMotion = { spot: shelter, entering: true, elapsed: 0 };
            return animateShelter();
          }
          return intent({ fixed: { ...shelter.position, yaw: body.heading }, busy: true });
        }
        return go(shelter.target, { busy: true, run: true, reach: .3, accept: p => reachable(p, shelter.target, .45) });
      }
      hiding = null;
      const follow = () => {
        const index = locate(friend.position);
        const goal = index > room + 1 ? spawn(room + 1) : index < room - 1 ? spawn(room - 1) : friend.position;
        return go(goal, { reach: index === room ? 1.7 : .35, run: false });
      };
      if (e && e.kind !== 'chase') return intent({});
      const chase = e?.kind === 'chase';
      allowLow = Boolean(chase);
      crouched = Boolean(chase && world.lowClearance(at, 1.35));
      if (order === 'wait' && !chase && !solo) return intent({});
      // Help only where a person already is. Never go ahead of everyone.
      const friendRoom = friend ? locate(friend.position) : -1;
      if (helpRoom !== run.next) { helpRoom = run.next; helpTime = 0; }
      const helping = auto && friendRoom === run.next;
      if (helping || solo || order === 'search' || order === 'open') helpTime += dt;
      const advancing = chase || solo || order === 'open' || order === 'search' || helping;
      if (!advancing || (room === 0 && run.next === 0 && order !== 'open' && !solo)) {
        if (!friend) return intent({});
        return follow();
      }
      if (room < run.next) {
        if (!hard) return go(spawn(room + 1), { run: chase, crouch: crouched });
        // Cross an observed open doorway using its physical threshold and approach side.
        const exit = closest(world.doors, at, room, d => d.open && d.amount >= .9 &&
          knownDoors.has(`${room}:${d.index}`) && d.collision && !d.blocker?.visible);
        if (!exit) return explore();
        const c = exit.collision;
        const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2;
        const dx = x - exit.target.x, dz = z - exit.target.z;
        const length = Math.hypot(dx, dz);
        if (length < .01) return explore();
        return go({ x: x + dx / length * 1.1, z: z + dz / length * 1.1 }, { run: chase, crouch: crouched });
      }
      if (room >= ROOM_COUNT) {
        if (solo && run.ready) run.finish();
        return intent({});
      }
      if (room !== run.next) return intent({});
      if (!chase && gesture?.hold) return intent({ busy: true });
      const plan = run.plan[room];
      if (!e && (run.isBlackout(room) || run.isDimmed(room)) && !run.lanternFor(body.id)) {
        const slot = run.inventoryFor(body.id).indexOf('lantern');
        if (slot >= 0 && act(body.id, 'use', room, slot, body)) return intent({ busy: true });
      }
      if (run.isBlackout(room)) return hard && !knownLamps.has(room) ? explore() : perform('lamp', closest(world.lamps, at, room));
      if (!e && (hard ? knownCharms.has(room) : plan.amulet) && !run.charmTaken(room) && !run.inventoryFor(body.id).includes('charm') &&
          run.inventoryFor(body.id).length < 4) {
        const charm = closest(world.charms, at, room, () => !hard || knownCharms.has(room));
        if (charm) return perform('charm', charm);
      }
      const bag = run.inventoryFor(body.id);
      for (const chest of world.chests) {
        if (chest.room === room && see(chest.target)) discovered.add(`${room}:${chest.slot}`);
      }
      const wantsSupplies = (hard || plan.loot) && !chase && bag.length < 4 && (order === 'search' || ((auto || solo) && !bag.includes('charm')));
      const needsKey = plan.mode === 'key' && !run.hasKey(room);
      if (needsKey || wantsSupplies) {
        const chest = closest(world.chests, at, room, c => !run.searched(room, c.slot) && (!hard || discovered.has(`${room}:${c.slot}`)));
        if (chest) {
          const action = searchInteraction(run, chest);
          return action ? perform(action, chest, chest.slot) : intent({ busy: true, face: chest.target });
        }
        if (needsKey) {
          // Explore the room rather than targeting an unseen container.
          if (hard) return explore();
          return intent({});
        }
        if (hard && order === 'search') return explore(true);
      }
      if (order === 'search' && !chase) return intent({ order: 'follow' });
      if (!chase && !solo && order !== 'open' && helpTime < HELP_DELAY) return follow();
      // Explore without targeting the hidden clue coordinates.
      if (hard && plan.mode === 'puzzle' && (plan.clues.some((_, slot) => !knownClues.has(`${room}:${slot}`)) || plan.crests.some((_, slot) => !knownDoors.has(`${room}:${slot}`)))) {
        return explore();
      }
      const observedPlan = hard && plan.mode === 'puzzle' ? {
        mode: plan.mode, rule: plan.rule,
        clues: plan.clues.map((_, slot) => knownClues.get(`${room}:${slot}`)),
        crests: plan.crests.map((_, slot) => knownDoors.get(`${room}:${slot}`))
      } : plan;
      // Conventional exits display the next room number; do not use hidden crest data.
      if (hard && plan.mode !== 'puzzle' && !knownExits.has(room)) return explore();
      const index = hard && plan.mode !== 'puzzle' ? knownExits.get(room) : shojiDoorChoice(observedPlan, run.sequenceStep(room));
      const door = world.doors.find(d => d.room === room && d.index === index);
      if (!run.canOpen(room)) return chase && door ? go(door.target, { run: true, crouch: crouched, reach: .7 }) : intent({});
      const motion = perform('door', door, index);
      return intent({ ...motion, run: chase, crouch: crouched });
    }
  };
}
