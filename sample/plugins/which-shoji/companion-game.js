import { DISPLAY_POT_SLOT } from '../../rooms/which-shoji/display-pot.js';
import { potParams } from '../../rooms/which-shoji/breakable-pot.js';
import { searchInteraction, searchNode } from '../../rooms/which-shoji/container-contents.js';
import { reachParams } from '../night-hotel/animation.js';
import { POT_READY } from '../../rooms/which-shoji/pot-motion.js';
import { createStamina } from '../night-hotel/api/stamina.js';
import { CHASE_CROUCH_SPEED } from '../night-hotel/game.js';
import { findPath } from '../ai-companion/path.js';
import { requiresCover, shojiShelterContains } from '../../rooms/which-shoji/shelter-layout.js';
import { fearAction, fearLevel } from '../night-hotel/api/fear-state.js';
import { closetMotionFrame, fabricMotionFrame } from './shelter-motion.js';
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { ROOM_COUNT, SHOJI_ROOM } from '../../rooms/which-shoji/layout.js';

// Without an order, seconds given to the people to open the next door themselves.
const HELP_DELAY = 10;
const RETRY_SECONDS = 5;
const BLOCKED_SECONDS = 1.5;
const SURVEY_RETRY_SECONDS = 12;
const SURVEY_ANGLE = 4 * Math.PI / 3; // Three overlapping 120° views cover the room.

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

export function createShojiCompanion({ session, world, paused, join, leave, partyId, act, reachable, visible = reachable, shelterAvailable = () => true }) {
  const { roomAt: locate, contains, spawn } = world;
  let previousRun, bodyRecord, down = false, crouched = false, allowLow = false, busy = false, hiding = null, gesture = null, helpRoom = -1, helpTime = 0;
  const stamina = createStamina();
  let shelterMotion = null, refuge = null, placementRoom = null;
  let exploration = null, threatMemory = null, threatAge = 0;
  let task = null, clock = 0;
  const deferred = new Map();
  const available = key => (deferred.get(key) ?? 0) <= clock;
  const defer = key => { deferred.set(key, clock + RETRY_SECONDS); task = null; };
  // Like Night Hotel, abandon a blocked interaction instead of requesting
  // the same impossible path on every frame. Retry after the world can change.
  const stalled = (key, body, dt) => {
    const at = body.position;
    if (task?.key !== key) task = { key, blocked: 0, x: at.x, z: at.z };
    else {
      task.blocked = body.blocked || distance(at, task) < dt * .05 ? task.blocked + dt : 0;
      task.x = at.x; task.z = at.z;
    }
    if (task.blocked < BLOCKED_SECONDS) return false;
    defer(key);
    return true;
  };
  const discovered = new Set(), knownShelters = new Set(), knownClues = new Map(), knownDoors = new Map(), knownExits = new Map(), knownLamps = new Set(), knownCharms = new Set();
  const closest = (items, at, room, filter = () => true) => items.filter(item => item.room === room && filter(item))
    .sort((a, b) => distance(a.target, at) - distance(b.target, at))[0];
  const canSee = (run, body, target) => {
    if (!target || !body || !contains(body.position)) return false;
    if (run.difficulty !== 'hard') return true;
    const at = body.position, room = locate(at);
    const dx = target.x - at.x, dz = target.z - at.z, range = Math.hypot(dx, dz);
    const dark = run.isDimmed(room) || run.isBlackout(room);
    const limit = !dark || run.lanternHeld(body.id) ? 4.5 : run.glowFor(body.id) > 0 ? 2.4 : 1.8;
    return range <= limit && (range < .65 || Math.sin(body.heading) * dx + Math.cos(body.heading) * dz >= range * .35) && visible(at, target, limit);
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
  const reset = () => { threatMemory = null; threatAge = 0; exploration = null; stamina.reset(); task = null; deferred.clear(); clock = 0; discovered.clear(); knownShelters.clear(); knownClues.clear(); knownDoors.clear(); knownExits.clear(); knownLamps.clear(); knownCharms.clear(); previousRun = null; bodyRecord = null; placementRoom = null; down = crouched = allowLow = busy = false; hiding = gesture = shelterMotion = refuge = null; helpRoom = -1; helpTime = 0; };
  return {
    active() { const on = Boolean(session()); if (!on) reset(); return on; },
    paused,
    calm: () => { const run = session(); return Boolean(run && !perceivedThreat(run)); },
    world: () => {
      const at = bodyRecord?.position;
      // Only nearby connected rooms are needed by the pathfinder.
      const index = placementRoom ?? (contains(at) && !down ? locate(at) : Math.min(ROOM_COUNT, session()?.next ?? 0));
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
        ready: run.plan[room]?.mode !== 'key' || run.hasKey(room) };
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
        order, say: [], action: { room: SHOJI_ROOM, ...fearAction(level), ...(gesture && { id: gesture.id ?? 'hotel-reach', params: gesture.params }) },
        // Respect the same expression preference as the hotel companion.
        present: (shown, { expressive }) => { if (!expressive) Object.assign(shown, fearAction(0)); }
      };
      crouched = allowLow = busy = false;
      placementRoom = null;
      if (!run || run.failure || run.complete) return { ...base, visible: false };
      const entering = previousRun !== run;
      if (entering) { threatMemory = null; threatAge = 0; exploration = null; stamina.reset(); task = null; deferred.clear(); clock = 0; }
      clock += dt;
      if (entering) { discovered.clear(); knownShelters.clear(); knownClues.clear(); knownDoors.clear(); knownExits.clear(); knownLamps.clear(); knownCharms.clear(); }
      previousRun = run;
      bodyRecord = body;
      join(body.id);
      if (run.failureFor(body.id)) { threatMemory = null; threatAge = 0; down = true; hiding = shelterMotion = refuge = null; return { ...base, visible: false }; }
      const friend = people.filter(p => p.id !== body.id && contains(p.position) && !run.failureFor(partyId(p.id)))
        .reduce((best, person) => !best || locate(person.position) > locate(best.position) ? person : best, null);
      if (entering || down || !contains(at)) {
        const anchor = down ? spawn(run.checkpoint) : friend?.position ?? spawn(run.next);
        placementRoom = locate(anchor);
        const yaw = !down && friend ? friend.yaw : world.yaw(placementRoom);
        if (down) { stamina.reset(); task = null; deferred.clear(); clock = 0; exploration = null; }
        down = false; hiding = shelterMotion = gesture = refuge = null;
        return { ...base, action: { room: SHOJI_ROOM, ...fearAction(0) }, place: true, friend: { id: friend?.id, position: anchor, yaw: yaw ?? Math.PI } };
      }
      // Nearby warnings are audible; distant encounters must not drive decisions.
      const rememberedDanger = Boolean(threatMemory);
      if (sensed) {
        threatMemory = { kind: sensed.kind, phase: sensed.phase, room: sensed.room };
        threatAge = 0;
      } else {
        threatAge += dt;
        if (threatAge >= 6) threatMemory = null;
      }
      const e = sensed ?? (run.difficulty === 'hard' ? threatMemory : null);
      // As in the hotel, an explicit hide order ends after the observed
      // danger passes; a voluntary hide during a safe room is still honored.
      if (rememberedDanger && !e && order === 'hide') base.order = order = 'follow';
      const solo = !friend;
      const intent = patch => {
        const motion = { ...base, ...(friend && { friend }), busy: level > 0 || Boolean(gesture), ...patch };
        if (motion.crouch && e?.kind === 'chase') motion.moveSpeed = CHASE_CROUCH_SPEED;
        if (run.difficulty === 'hard') {
          const moving = motion.goal && (distance(at, motion.goal) > (motion.reach ?? .35) || motion.accept && !motion.accept(at));
          const speed = stamina.speed(dt, moving && motion.run && !motion.crouch);
          motion.run = Boolean(moving && motion.run && !motion.crouch && !stamina.spent && !stamina.exhausted);
          if (moving && !motion.crouch) motion.moveSpeed = speed;
          motion.rescue = false;
          if (stamina.exhausted && !motion.fixed && !motion.action.shojiCovered) {
            delete motion.goal; delete motion.fixed;
            motion.moveSpeed = 0;
            motion.busy = true;
            motion.action = { ...motion.action, ...stamina.action };
          }
          stamina.tick(dt, (body.seated ?? 0) >= .95);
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
      if (run.difficulty === 'hard' && stamina.exhausted && !shelterMotion) {
        task = null;
        busy = true;
        return intent({ busy: true, ...(!shelterMotion && requiresCover(hiding) && shojiShelterContains(hiding, room, at, true) && {
          action: { ...base.action, shojiCovered: true, concealed: true }
        }) });
      }
      const go = (goal, patch = {}) => intent({ goal, reach: .35, crouch: crouched, ...patch });
      const explore = (once = false, urgent = false) => {
        if (exploration?.room !== room || exploration.low !== allowLow || exploration.once !== once || exploration.urgent !== urgent) {
          const bounds = world.nearBounds(room), origin = spawn(room);
          const points = [], obstacles = world.colliders(allowLow);
          const clear = p => !obstacles.some(b => p.x > b.minX - .3 && p.x < b.maxX + .3 && p.z > b.minZ - .3 && p.z < b.maxZ + .3);
          // In a warning there is no time to walk back to a generic survey
          // grid before looking for cover. Start with the actor's own view.
          if (urgent) points.push({ x: at.x, z: at.z });
          if (locate(origin) === room && clear(origin) && points.every(q => distance(origin, q) >= .9)) points.push(origin);
          for (let x = Math.ceil(bounds.minX); x < bounds.maxX; x += 1.5) {
            for (let z = Math.ceil(bounds.minZ); z < bounds.maxZ; z += 1.5) {
              const p = { x, z };
              if (locate(p) === room && clear(p) && points.every(q => distance(p, q) >= .9)) points.push(p);
            }
          }
          exploration = { room, low: allowLow, once, urgent, points, visited: new Set(), blocked: new Map(), target: null, best: Infinity, stalled: 0, scan: 0, retryAt: 0, lastSurvey: null, direction: 1 };
        }
        const s = exploration;
        if (!s.target) {
          let candidates = s.points.filter(p => !s.visited.has(p) && (s.blocked.get(p) ?? 0) <= clock);
          if (!candidates.length && once) { exploration = null; return intent({ order: 'follow', busy: false }); }
          if (!candidates.length && s.visited.size) {
            // Do not immediately repeat a sweep, especially when only the
            // current position is reachable. Retry after light/doors may change.
            if (!s.retryAt) s.retryAt = clock + (urgent ? 1.5 : SURVEY_RETRY_SECONDS);
            if (clock < s.retryAt) return intent({ busy: true });
            const retry = s.points.filter(p => (s.blocked.get(p) ?? 0) <= clock);
            if (!retry.length) return intent({ busy: true });
            s.visited.clear();
            s.retryAt = 0;
            const elsewhere = retry.filter(p => !s.lastSurvey || distance(p, s.lastSurvey) >= .9);
            candidates = elsewhere.length ? elsewhere : retry;
          }
          // Prefer nearby unobstructed exploration points before routing around furniture.
          const score = p => distance(p, at) + (reachable(at, p, 4.5) ? 0 : 4);
          s.target = candidates.map(p => ({ p, score: score(p) })).sort((a, b) => a.score - b.score)[0]?.p;
          s.best = Infinity; s.stalled = 0; s.scan = 0;
          if (s.target) s.retryAt = 0;
        }
        if (!s.target) return intent({ busy: true });
        const d = distance(at, s.target);
        if (d < .45) {
          // The current field of view already covers over 120°. A 240°
          // sweep sees the rest without a full spin, then move on or wait.
          const rate = urgent || e?.kind === 'chase' ? 4 : 1.6;
          const turn = Math.min(dt * rate, Math.max(0, SURVEY_ANGLE - s.scan));
          s.scan += turn;
          const direction = s.direction;
          if (s.scan >= SURVEY_ANGLE - 1e-6) {
            s.visited.add(s.target);
            s.lastSurvey = s.target;
            s.target = null;
            s.direction = -direction;
          }
          return intent({ busy: true, turn: turn * direction });
        }
        s.scan = 0;
        if (d < s.best - .1) { s.best = d; s.stalled = 0; }
        else s.stalled += dt;
        if (body.blocked && s.stalled >= BLOCKED_SECONDS || s.stalled >= (urgent || e?.kind === 'chase' ? 2 : 8)) { s.blocked.set(s.target, once ? Infinity : clock + 20); s.target = null; return intent({ busy: true }); }
        return go(s.target, { busy: true, reach: .3, run: urgent || e?.kind === 'chase', crouch: crouched });
      };
      const taskKey = (kind, index = 0) => `${room}:${kind}:${index}`;
      const perform = (kind, target, index = 0, patch = {}) => {
        if (!target) return intent({});
        const key = taskKey(kind, index);
        if (hard && !available(key)) return explore();
        busy = true;
        const reach = kind === 'door' ? 1.45 : kind === 'break' ? .4 : 1.25;
        if (reachable(at, target.target, reach)) {
          const mistakes = run.mistakes;
          const done = act(body.id, kind, room, index, body);
          if (hard && kind === 'door' && run.mistakes > mistakes && run.penalty === 'fright') stamina.fright();
          if (done) {
            task = null;
            const searching = kind === 'openContainer' || kind === 'search';
            const mode = kind === 'search' || kind === 'charm' ? 'pickup' : 'reach';
            const node = searching ? searchNode(target, kind) : null;
            gesture = kind === 'break' ? { id: 'shoji-pot-throw', time: POT_READY, room, hold: true, params: potParams(target) } :
              { time: 1.1, room, hold: searching, params: node ? reachParams(node, mode) :
                { position: [target.target.x, searching ? .4 : 1, target.target.z], mode, prop: '' } };
          } else if (hard) defer(key);
          return intent({ busy: true, face: target.target, order: done && order === 'open' && run.next !== room ? 'follow' : order });
        }
        if (hard && stalled(key, body, dt)) return explore();
        return go(target.target, { busy: true, reach, accept: p => reachable(p, target.target, reach), ...patch });
      };
      const shelterKey = spot => `${spot.room}:${spot.target.x}:${spot.target.z}`;
      const see = target => canSee(run, body, target);
      for (const spot of world.shelters ?? []) {
        if (spot.room !== room) continue;
        // The actual furniture can be recognized from a visible face even
        // when its interaction point is on the far side.
        if (see(spot.target) || spot.sight?.some(see)) knownShelters.add(shelterKey(spot));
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
      const crossKnownPassage = sprint => {
        // Cross an observed open doorway using its physical threshold and approach side.
        const exit = closest(world.doors, at, room, d => d.open &&
          knownDoors.has(`${room}:${d.index}`) && d.collision && !d.blocker?.visible && available(taskKey('cross', d.index)));
        if (!exit) return null;
        // Let the physically visible door finish sliding instead of turning
        // away before the shared collision system admits passage.
        if (exit.amount < .93) return intent({ busy: true, face: exit.target });
        if (stalled(taskKey('cross', exit.index), body, dt)) return null;
        const c = exit.collision;
        const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2;
        const dx = x - exit.target.x, dz = z - exit.target.z;
        const length = Math.hypot(dx, dz);
        if (length < .01) return null;
        return go({ x: x + dx / length * 1.1, z: z + dz / length * 1.1 }, { run: sprint, crouch: crouched });
      };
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
        const usable = spot => spot.room === room && shelterAvailable(spot, body.id) &&
          (!hard || knownShelters.has(shelterKey(spot)) && available(`hide:${shelterKey(spot)}`));
        if (refuge && (!world.shelters.includes(refuge) || !usable(refuge))) refuge = null;
        if (hard && !refuge && !hiding) {
          // Night Hotel ranks known shelters by actual walking distance and
          // avoids competing for the one nearest another player. Do the same
          // rather than blindly trusting straight-line distance through walls.
          const candidates = world.shelters.filter(usable).sort((a, b) => distance(at, a.target) - distance(at, b.target)).slice(0, 4);
          const geometry = { boxes: world.colliders(), bounds: world.nearBounds(room) };
          let best = Infinity;
          for (const spot of candidates) {
            const path = findPath(at, spot.target, { ...geometry, done: p => reachable(p, spot.target, .45) });
            if (!path) { defer(`hide:${shelterKey(spot)}`); continue; }
            const cost = path.reduce((sum, p, i) => sum + (i ? distance(path[i - 1], p) : 0), 0) +
              (friend && distance(friend.position, spot.target) < 1.5 ? 2 : 0);
            if (cost < best) { best = cost; refuge = spot; }
          }
        }
        const shelter = hiding?.room === room ? hiding : hard ? refuge : closest(world.shelters, at, room, usable);
        if (!shelter && e?.room === room && e.kind !== 'chase') {
          const slot = run.inventoryFor(body.id).indexOf('talisman');
          if (slot >= 0 && act(body.id, 'use', room, slot, body)) {
            threatMemory = null; threatAge = 0;
            return intent({ busy: true, order: order === 'hide' ? 'follow' : order });
          }
        }
        if (!shelter) {
          if (!hard) return e && room < e.room ? go(spawn(room + 1), { run: true, busy: true }) : intent({ busy: true });
          // The warning can start while MetAI is still in an earlier,
          // shelterless room. Use a remembered, physically open passage
          // rather than searching for cover that is not there.
          if (e && room < e.room) {
            const passage = crossKnownPassage(true);
            if (passage) return passage;
          }
          return explore(false, Boolean(e));
        }
        busy = true;
        if (hiding === shelter || reachable(at, shelter.target, .45)) {
          hiding = shelter;
          if (requiresCover(shelter)) {
            shelterMotion = { spot: shelter, entering: true, elapsed: 0 };
            return animateShelter();
          }
          return intent({ fixed: { ...shelter.position, yaw: body.heading }, busy: true });
        }
        if (hard && stalled(`hide:${shelterKey(shelter)}`, body, dt)) { refuge = null; return explore(false, Boolean(e)); }
        return go(shelter.target, { busy: true, run: true, reach: .45, accept: p => reachable(p, shelter.target, .45) });
      }
      hiding = refuge = null;
      const follow = () => {
        const index = locate(friend.position);
        const goal = index > room + 1 ? spawn(room + 1) : index < room - 1 ? spawn(room - 1) : friend.position;
        return go(goal, { reach: index === room ? 1.7 : .35, run: false });
      };
      if (e && e.kind !== 'chase') return intent({});
      const chase = e?.kind === 'chase';
      // Do not stand up inside a low beam if the encounter ends while
      // crossing it. Stay crouched until the body clears the obstacle.
      allowLow = Boolean(chase || world.lowClearance(at, .35));
      crouched = Boolean(allowLow && world.lowClearance(at, 1.35));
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
        return crossKnownPassage(chase) ?? explore();
      }
      if (room >= ROOM_COUNT) {
        if (solo && run.ready) run.finish();
        return intent({});
      }
      if (room !== run.next) return intent({});
      if (!chase && gesture?.hold) return intent({ busy: true });
      const plan = run.plan[room];
      if (!e && (run.isBlackout(room) || run.isDimmed(room)) && !run.lanternHeld(body.id) && !run.glowFor(body.id)) {
        if (run.lanternFor(body.id) && act(body.id, 'lantern', room, 0, body)) return intent({ busy: true });
        const slot = run.inventoryFor(body.id).indexOf('lantern');
        if (slot >= 0 && act(body.id, 'use', room, slot, body)) return intent({ busy: true });
      }
      if (run.isBlackout(room) && knownLamps.has(room)) {
        const lamp = closest(world.lamps, at, room);
        if (lamp && reachable(at, lamp.target, 1.25)) return perform('lamp', lamp);
      }
      if (!e && (hard ? knownCharms.has(room) : plan.amulet) && !run.charmTaken(room) && !run.inventoryFor(body.id).includes('charm') &&
          run.inventoryFor(body.id).length + Number(Boolean(run.lanternFor(body.id))) < 4) {
        const charm = closest(world.charms, at, room, () => !hard || knownCharms.has(room) && available(taskKey('charm')));
        if (charm) return perform('charm', charm);
      }
      const bag = run.inventoryFor(body.id);
      for (const chest of world.chests) {
        if (chest.room === room && see(chest.target)) discovered.add(`${room}:${chest.slot}`);
      }
      const wantsSupplies = (hard || plan.loot || world.chests.some(c => c.room === room && c.slot === DISPLAY_POT_SLOT)) && !chase && bag.length + Number(Boolean(run.lanternFor(body.id))) < 4 && (order === 'search' || ((auto || solo) && !bag.includes('charm')));
      const needsKey = plan.mode === 'key' && !run.hasKey(room);
      if (needsKey || wantsSupplies) {
        const eligible = c => (!needsKey || c.slot !== DISPLAY_POT_SLOT) && !run.searched(room, c.slot) &&
          (!hard || discovered.has(`${room}:${c.slot}`) && available(taskKey(searchInteraction(run, c), c.slot)));
        // Retain a reachable task while walking around furniture. A nearer
        // chest on the other side of a wall must not reverse the route.
        const committed = hard && task && world.chests.find(c => c.room === room && eligible(c) &&
          task.key === taskKey(searchInteraction(run, c), c.slot));
        const chest = committed || closest(world.chests, at, room, eligible);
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
      if (hard && plan.mode === 'puzzle' && (plan.rule === 'missing'
        ? plan.clues.some((_, slot) => !knownClues.has(`${room}:${slot}`))
        : !knownClues.has(`${room}:${plan.rule === 'sequence' ? run.sequenceStep(room) : 0}`))) return explore();
      const observedPlan = hard && plan.mode === 'puzzle' ? {
        mode: plan.mode, rule: plan.rule,
        clues: plan.clues.map((_, slot) => knownClues.get(`${room}:${slot}`)),
        crests: plan.crests.map((_, slot) => knownDoors.get(`${room}:${slot}`))
      } : plan;
      // Conventional exits display the next room number; do not use hidden crest data.
      if (hard && plan.mode !== 'puzzle' && !knownExits.has(room)) return explore();
      // Only compare actually read crests. A matching door is sufficient;
      // forcing a full survey of every wrong door wastes time in wide rooms.
      const index = hard && plan.mode !== 'puzzle' ? knownExits.get(room) : hard && observedPlan.rule === 'missing'
        ? observedPlan.crests.findIndex(crest => crest !== undefined && !observedPlan.clues.includes(crest))
        : shojiDoorChoice(observedPlan, run.sequenceStep(room));
      if (index < 0) return hard ? explore() : intent({});
      const door = world.doors.find(d => d.room === room && d.index === index);
      if (!run.canOpen(room)) return chase && door ? go(door.target, { run: true, crouch: crouched, reach: .7 }) : intent({});
      return perform('door', door, index, { run: chase, crouch: crouched });
    }
  };
}
