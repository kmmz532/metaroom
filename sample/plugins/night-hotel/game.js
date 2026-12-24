import { ROOM_COUNT, CHASE_START, CHASE_END, CHECKPOINTS, isChaseRoom, isJunctionRoom, planRoom, roomPositions } from '../../rooms/night-hotel/room-plan.js';
import { HORROR_DIFFICULTIES, horrorTiming } from './api/difficulty.js';
import { ITEM_CODES, MAX_COINS, RESTOCKED, SOLD_LIMIT, canCarry, drawerCoins, isSold, markSold, shopGoods, startCoins, validInventory } from './shop.js';

export const FINALE_CIRCUITS = 3;
export const isChasePhase = phase => phase==='chase-intro'||phase==='chase';
export const hasRoomBit = (mask,room) => Math.floor(mask/2**(room-1))%2===1;
export const setRoomBit = (mask,room,on=true) => hasRoomBit(mask,room)===on?mask:mask+(on?1:-1)*2**(room-1);
export const chasePosition = (positions,elapsed) => positions[CHASE_START-1].centre+positions[CHASE_START-1].depth/2+7-2.25*elapsed;
export const CHASE_MIN_SPEED = 3.7;
export const CHASE_CROUCH_SPEED = 2.35;
export const DIFFICULTIES = HORROR_DIFFICULTIES;
export const difficultyOf = s => s?.difficulty ?? 'classic';
export const validDifficulty = value => DIFFICULTIES.includes(value);
export const DIFFICULTY_RULES = Object.freeze({
  classic: Object.freeze({ ...horrorTiming.classic, checkpoints: Object.freeze([...CHECKPOINTS]), hearts: 0 }),
  hard: Object.freeze({ ...horrorTiming.hard, checkpoints: Object.freeze([25]), hearts: 3 })
});
export const rulesFor = difficulty => DIFFICULTY_RULES[difficulty] ?? DIFFICULTY_RULES.classic;
export function hardEncounterDelay(seed, room, attempt = 0) {
  let hash = Math.imul(seed ^ Math.imul(room, 0x9e3779b9) ^ Math.imul(attempt, 0x85ebca6b), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  const roll = ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
  return roll < .25 ? roll * 8 : roll < .75 ? 3 + (roll - .25) * 20 : 14 + (roll - .75) * 64;
}
export function encounterPasses(s, threat) {
  if (difficultyOf(s) !== 'hard') return threat === 'echo' ? 2 : 1;
  if (s.room < 16) return 1;
  if (s.room < 35) return 2;
  return 3;
}
export function hardRepeatDelay(seed, room, attempt, pass) {
  let h = Math.imul(seed ^ Math.imul(room, 0x9e3779b9) ^ Math.imul(attempt, 0x85ebca6b) ^ Math.imul(pass, 0x27d4eb2d), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  const r = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  return r < .15 ? 3 + r / .15 * 5 : r < .65 ? 8 + (r - .15) / .5 * 12 : 20 + (r - .65) / .35 * 20;
}
export const perceivedPhase = s => difficultyOf(s) === 'hard' && ['waiting','rebound'].includes(s?.phase) ? 'safe' : s?.phase;
export const warningTime = s => { const rules = rulesFor(difficultyOf(s)); return s.pass ? rules.repeatWarning : rules.warning; };
export const searchHintDelay = s => rulesFor(difficultyOf(s)).hintDelay;
export const MAX_PLAYERS = 4;
// Party slot 1: false = active, 1 = eliminated, 2 = under furniture, 3+ = wardrobe.
export const ELIMINATED = 1;
export const isEliminated = (s,id) => s?.party?.some(m=>m[0]===id&&m[1]===ELIMINATED)??false;
// Hearts absorb small mistakes only: a hit by a presence still eliminates at once.
// Party slot 3 counts the lost hearts and exists only after the first one is lost.
export const heartsOf = (s,id) => Math.max(0,rulesFor(difficultyOf(s)).hearts-(s.party.find(m=>m[0]===id)?.[3]??0));
export const livingMembers = s => s.party.filter(m=>m[1]!==ELIMINATED);
export const BACKTRACK = 4;
export const PASS_TIME = 3.6;
export const CLOSET_PRESSURE = Object.freeze({ warning: 32, eject: 42, cooldown: 3 });
// A presence starts two rooms back, or in the room of a member who stayed further behind.
export const reachableRear = (s) => (checkpointDoorClosed(s) ? Math.max(s.start, firstRoom(s.room)) : firstRoom(s.room));
export const threatStartRoom = (s) => s.rear ?? Math.max(s.start, firstRoom(s.room), s.room - 2);
export const checkpointsFor = (difficulty = 'classic') => rulesFor(difficulty).checkpoints;
export const checkpoint = (room, difficulty = 'classic') => [1,...checkpointsFor(difficulty)].filter(n=>n<=room).at(-1)??1;
export const firstRoom = (frontier) => Math.max(1, frontier - BACKTRACK);
export const closetCode = (room, index) => 3 + (room - 1) * 4 + index;
export const isClosetHidden = (value) => Number.isInteger(value) && value >= 3 && value <= closetCode(ROOM_COUNT, 3);
export const closetIndex = (value) => (value - 3) % 4;
export const closetRoom = (value) => Math.floor((value - 3) / 4) + 1;
const LOOT_BASE = 2 ** ROOM_COUNT;
export const chestOpen=(s,room)=>hasRoomBit(s.c,room);
export const powerRestored = (s,room) => hasRoomBit(s.p,room);
export const roomUnpowered = (s,plan,room) => hasRoomBit(s.broken,room) || (plan.dark && !powerRestored(s,room));
export const lootAccessible = (s,plan,room) => Boolean(plan.loot && (!plan.chest || chestOpen(s,room)) && (plan.lootDrawer < 0 || (openedDrawers(s,room) & (1 << plan.lootDrawer))));
export const inventoryOf = (s,id) => s.party.find(m=>m[0]===id)?.[2] ?? '';
export const lockpickCount = (s,id) => (id === undefined ? s.party.map(m=>m[2]).join('') : inventoryOf(s,id)).split('P').length-1;
export const lockpickTaken = (s, room) => hasRoomBit(s.l,room);
export const sideState = (s, room) => parseInt(s.d.slice((room - 1) * 2, room * 2), 16) || 0;
export const circuitOn = (s,index,room=ROOM_COUNT) => Boolean(sideState(s,room)&(1<<index));
export const objectiveReady = (s,plan=planRoom(s.seed,s.room,difficultyOf(s)),room=s.room) => !plan.lever||circuitOn(s,0,room);
export const finaleCount = s => Array.from({length:FINALE_CIRCUITS},(_,i)=>circuitOn(s,i)).filter(Boolean).length;
export const finaleReady = s => s.room!==ROOM_COUNT || finaleCount(s)===FINALE_CIRCUITS;
export const sideOpen = (s, room, index) => Boolean(sideState(s, room) & (1 << index));
export const sideKeyTaken = (s, room) => Boolean(sideState(s, room) & 64);
export const sideUnlocked = (s, room) => Boolean(sideState(s, room) & 128);
export const keyAccessible = (s, plan, room) => Boolean(plan.keyPlace &&
  (plan.keyPlace !== 'drawer' || openedDrawers(s, room) & (1 << plan.keyDrawer)) &&
  (plan.keyPlace !== 'side' || plan.keySide !== plan.sideLocked || sideUnlocked(s, room)));

const isActive = (phase) => !['failed', 'complete', 'opening'].includes(phase);

export function createRun(seed, leader, start = 1, attempt = 0, difficulty = 'classic', random = Math.random) {
  const state = { seed: seed >>> 0, difficulty:validDifficulty(difficulty)?difficulty:'classic', room: 1, phase: 'safe', time: 0, key: false, keyMethod: null, backOpen:false, opened: 0, pass: 0, history: '0'.repeat(start - 1), broken: 0, coins: startCoins(start), sold: 0, start, attempt, l: 0, c: 0, p: 0, d: '00'.repeat(ROOM_COUNT), stats: [0,0,0,0,0,1], party: [[leader, false, 'F']] };
  // Elapsed milliseconds, exit keys, guest keys, encounters survived, lockpicks spent, peak party.
  let elapsedMs = 0;
  const closetPressure = new Map();
  const closetCooldown = new Map();
  // Only the host needs to know which drawers were searched and whom the salt protects.
  const searched = new Set();
  const warded = new Set();
  function enter(number) {
    closetPressure.clear();
    closetCooldown.clear();
    warded.clear();
    delete state.rear;
    const plan = planRoom(state.seed, number, difficultyOf(state));
    Object.assign(state, { room: number, phase: isChaseRoom(number)?'chase-intro':plan.threat ? 'waiting' : 'safe', time: isChaseRoom(number)?2.5:plan.threat ? (difficultyOf(state) === 'hard' ? hardEncounterDelay(state.seed, number, state.attempt) : plan.delay) : 0,
      key: false, keyMethod:null, opened: 0, pass: 0 });
    const restored=checkpointsFor(difficultyOf(state)).includes(number);
    for (const member of state.party) {
      if(member[1]!==ELIMINATED||restored) member[1] = false;
      if(restored) member.length = 3;
    }
  }
  enter(start);
  const memberOf = (id) => state.party.find(([member]) => member === id);
  function setDifficulty(value) {
    if(state.room!==1||state.phase!=='safe'||!validDifficulty(value)||difficultyOf(state)===value)return false;
    state.difficulty=value;return true;
  }
  function join(id) {
    if (memberOf(id)) return true;
    if (state.party.length >= MAX_PLAYERS || !(['safe','waiting'].includes(state.phase) || state.phase==='chase-intro' && state.time===2.5)) return false;
    state.party.push([id, false, 'F']);
    state.stats[5] = Math.max(state.stats[5],state.party.length);
    return true;
  }
  function remove(id) {
    state.party = state.party.filter(([member]) => member !== id);
    closetPressure.delete(id);
    closetCooldown.delete(id);
  }
  function rename(oldId, newId) {
    const member = memberOf(oldId);
    if (member && !memberOf(newId)) {
      member[0] = newId;
      for(const map of [closetPressure,closetCooldown]) if(map.has(oldId)){map.set(newId,map.get(oldId));map.delete(oldId);}
    }
  }
  // Returns 'eliminated' when the last heart is gone.
  function hurt(id, room = state.room) {
    const member = memberOf(id);
    if (!rulesFor(difficultyOf(state)).hearts || !member || member[1]===ELIMINATED) return false;
    member[3] = (member[3] ?? 0) + 1;
    if (heartsOf(state,id) > 0) return true;
    casualties('wound', { id, room });
    return 'eliminated';
  }
  function heal(member) {
    if (!member[3] || --member[3]) return;
    member.length = 3;
  }
  // The first opening of a drawer. Returns what the member found, or null.
  function searchDrawer(member, room, index) {
    const key = room + ':' + index;
    if (searched.has(key)) return null;
    searched.add(key);
    const plan = planRoom(state.seed, room, difficultyOf(state));
    if (index === plan.keyDrawer || index === plan.lootDrawer) return null;
    if (member[3] && random() < .15) { heal(member); return { bandage: true }; }
    const coins = Math.min(MAX_COINS - state.coins, drawerCoins(state.seed, room, index));
    state.coins += coins;
    return coins ? { coins } : null;
  }
  function buy(member, room, index) {
    const item = shopGoods(state.seed, room, rulesFor(difficultyOf(state)).hearts > 0).find(goods => goods.index === index);
    if (!item || room < Math.max(state.start, firstRoom(state.room)) || room > state.room || state.coins < item.price || isSold(state.sold, room, index)) return false;
    if (item.kind === 'bandage') {
      if (!member[3]) return false;
      heal(member);
    } else if (ITEM_CODES[item.kind]) {
      if (!canCarry(member[2], item.kind)) return false;
      member[2] += ITEM_CODES[item.kind];
    }
    state.coins -= item.price;
    if (!RESTOCKED.includes(item.kind)) state.sold = markSold(state.sold, room, index);
    return { bought: item.kind };
  }
  const canAdvance = () => (state.phase === 'safe' || difficultyOf(state) === 'hard' && state.phase === 'rebound' && state.pass > 0) && livingMembers(state).length>0 && !livingMembers(state).some(([, hidden]) => hidden) &&
    (!planRoom(state.seed, state.room, difficultyOf(state)).keyPlace || state.key) && finaleReady(state) && objectiveReady(state);
  function act(id, kind, index, room = state.room) {
    const member = memberOf(id);
    if (!member || member[1]===ELIMINATED || !isActive(state.phase) || isChasePhase(state.phase)) return false;
    if (kind === 'hide' || kind === 'hide-bed') {
      if (member[1] || (kind==='hide' && (closetCooldown.get(id)??0)>0)) return false;
      if (kind === 'hide-bed' && planRoom(state.seed, room, difficultyOf(state)).layout !== 'bedroom') return false;
      if (kind === 'hide-bed') member[1] = 2;
      else {
        const slot = index ?? 0;
        if (!Number.isInteger(room) || room < firstRoom(state.room) || room > state.room ||
          !Number.isInteger(slot) || slot < 0 || slot >= planRoom(state.seed, room, difficultyOf(state)).closets) return false;
        const code = closetCode(room, slot);
        if (state.party.some(([, hidden]) => hidden === code)) return false;
        member[1] = code;
      }
      return true;
    }
    if (kind === 'unhide') {
      if (!member[1]) return false;
      member[1] = false;
      closetPressure.delete(id);
      return true;
    }
    if (member[1]) return false;
    if(kind==='reopen'){
      if(!checkpointDoorClosed(state)||![state.start-1,state.start].includes(room))return false;
      state.backOpen=true;return true;
    }
    if ((kind === 'drawer' || kind === 'drawer-close') && Number.isInteger(index) && index >= 0 && index < 3 &&
      Number.isInteger(room) && room >= Math.max(state.start, firstRoom(state.room)) && room <= state.room) {
      const mask = openedDrawers(state, room);
      const next = kind === 'drawer' ? mask | (1 << index) : mask & ~(1 << index);
      if (mask === next) return false;
      if (room === state.room) state.opened = next;
      else state.history = state.history.slice(0, room - 1) + next + state.history.slice(room);
      return kind === 'drawer' && searchDrawer(member, room, index) || true;
    }
    if (kind === 'discard-lighter') {
      if (!member[2].includes('L')) return false;
      member[2]=member[2].replace('L','');
      return true;
    }
    if (kind === 'restore-power') {
      if(state.phase!=='safe'||!Number.isInteger(room)||room<Math.max(state.start,firstRoom(state.room))||room>state.room)return false;
      const plan=planRoom(state.seed, room, difficultyOf(state));
      if(!plan.powerPanel||!roomUnpowered(state,plan,room))return false;
      state.p=setRoomBit(state.p,room);
      state.broken=setRoomBit(state.broken,room,false);
      return true;
    }
    if (kind === 'chest') {
      if(!Number.isInteger(room)||room<Math.max(state.start,firstRoom(state.room))||room>state.room||!planRoom(state.seed, room, difficultyOf(state)).chest||chestOpen(state,room))return false;
      state.c=setRoomBit(state.c,room);
      return true;
    }
    if (kind === 'buy') return buy(member, room, index);
    if (Object.hasOwn(ITEM_CODES, kind)) {
      if (!Number.isInteger(room) || room < Math.max(state.start, firstRoom(state.room)) || room > state.room ||
        planRoom(state.seed, room, difficultyOf(state)).loot !== kind || !lootAccessible(state,planRoom(state.seed, room, difficultyOf(state)),room) || lockpickTaken(state, room) || !canCarry(member[2], kind)) return false;
      member[2] += ITEM_CODES[kind];
      state.l=setRoomBit(state.l,room);
      return true;
    }
    if (['side-key', 'side-open', 'side-close', 'side-pick'].includes(kind)) {
      if (!Number.isInteger(room) || room < Math.max(state.start, firstRoom(state.room)) || room > state.room) return false;
      const plan = planRoom(state.seed, room, difficultyOf(state));
      if (plan.layout !== 'corridor') return false;
      let mask = sideState(state, room);
      if (kind === 'side-key') {
        if (mask & 64 || mask & 128) return false;
        mask |= 64;
        state.stats[2]++;
      } else {
        if (!Number.isInteger(index) || index < 0 || index >= 6) return false;
        const bit = 1 << index;
        if (kind === 'side-close') {
          if (!(mask & bit)) return false;
          mask &= ~bit;
        } else {
          if (mask & bit) return false;
          if (index === plan.sideLocked && !(mask & 128)) {
            if (kind === 'side-pick') {
              if (lockpickCount(state,id) < 1) return false;
              member[2]=member[2].replace('P','');
              state.stats[4]++;
            } else if (!(mask & 64)) return false;
            mask |= 128;
          } else if (kind === 'side-pick') return false;
          mask |= bit;
        }
      }
      state.d = state.d.slice(0, (room - 1) * 2) + mask.toString(16).padStart(2, '0') + state.d.slice(room * 2);
      return true;
    }
    if (room !== state.room) return false;
    if (kind === 'circuit') {
      const count=room===ROOM_COUNT?FINALE_CIRCUITS:planRoom(state.seed, room, difficultyOf(state)).lever?1:0;
      if(state.phase!=='safe'||!Number.isInteger(index)||index<0||index>=count||circuitOn(state,index,room))return false;
      const mask=sideState(state,room)|(1<<index);
      state.d=state.d.slice(0,(room-1)*2)+mask.toString(16).padStart(2,'0')+state.d.slice(room*2);
      return true;
    }
    if (kind === 'pick-lock') {
      if (!(state.phase === 'safe' || difficultyOf(state) === 'hard' && state.phase === 'rebound') || state.key || !planRoom(state.seed, room, difficultyOf(state)).keyPlace || lockpickCount(state,id) === 0) return false;
      member[2]=member[2].replace('P','');
      state.stats[4]++;
      state.key = true;state.keyMethod='pick';
      return true;
    }
    if (kind === 'key') {
      if (state.key || !keyAccessible(state, planRoom(state.seed, state.room, difficultyOf(state)), room)) return false;
      state.key = true;state.keyMethod='key';
      state.stats[1]++;
      return true;
    }
    if(kind==='wrong-door'&&rulesFor(difficultyOf(state)).hearts){
      const layout=roomPositions(state.seed)[room-1];
      const count=layout.junction?2:layout.decoyX!==null?1:0;
      if(!Number.isInteger(index)||index<0||index>=count)return false;
      if (hurt(id, room) === 'eliminated') return 'eliminated';
      if (random() < .6) return 'fright';
      state.broken=setRoomBit(state.broken,room);
      // A mistake can draw an already approaching presence closer. Do not
      // spawn an unplanned threat in a room without suitable hiding places.
      if(state.phase==='waiting')state.time=Math.min(state.time,1.5);
      return true;
    }
    if (kind === 'door' && canAdvance()) {
      state.phase = 'opening';
      state.time = 0.8;
      return true;
    }
    return false;
  }
  // The part of an action that a guest can tell from the shared state. Hidden chance stays with the host.
  function predict(id, kind, index, room = state.room) {
    if (kind === 'wrong-door') return false;
    if (kind === 'drawer') searched.add(room + ':' + index);
    return act(id, kind, index, room);
  }
  function setBedHidden(id, hidden) {
    const member = memberOf(id);
    if (!isActive(state.phase) || !member || member[1]===ELIMINATED || isClosetHidden(member[1]) || member[1] === (hidden ? 2 : false)) return false;
    member[1] = hidden ? 2 : false;
    return true;
  }
  // The closet itself becomes hostile if occupied for too long outside
  // an encounter. Pause and reset pressure during dangerous passes.
  // Physical hiding under furniture is intentionally unaffected.
  function updateClosetPressure(dt) {
    if(!isActive(state.phase))return [];
    const delta=Number.isFinite(dt)?Math.max(0,dt):0;
    const safeToExit=state.phase==='safe';
    const events=[];
    for(const member of state.party){
      const [id,hidden]=member;
      const remaining=Math.max(0,(closetCooldown.get(id)??0)-delta);
      if(remaining>0)closetCooldown.set(id,remaining);else closetCooldown.delete(id);
      if(!safeToExit || !isClosetHidden(hidden) || [1,2,3,...CHECKPOINTS].includes(closetRoom(hidden))){
        closetPressure.delete(id);
        continue;
      }
      const previous=closetPressure.get(id)??0;
      const age=previous+delta;
      if(age>=CLOSET_PRESSURE.eject){
        member[1]=false;
        closetPressure.delete(id);
        closetCooldown.set(id,CLOSET_PRESSURE.cooldown);
        hurt(id,closetRoom(hidden));
        events.push({id,forced:true});
      }else{
        closetPressure.set(id,age);
        if(previous<CLOSET_PRESSURE.warning&&age>=CLOSET_PRESSURE.warning)events.push({id,forced:false});
      }
    }
    return events;
  }
  function fail(cause,hit){
    const room=Number.isInteger(hit?.room)&&hit.room>=firstRoom(state.room)&&hit.room<=state.room?hit.room:state.room;
    state.failure=[room,cause];state.phase='failed';
  }
  // Report identified hits individually, while preserving legacy fail-all callbacks.
  function casualties(cause,hits){
    const list=Array.isArray(hits)?hits:hits?[hits]:[];
    if(!list.length)return false;
    if(list.some(hit=>typeof hit?.id!=='string')){fail(cause,list[0]);return true;}
    for(const hit of list){const member=memberOf(hit.id);if(member&&member[1]!==ELIMINATED){
      // Salt turns one pass of a presence away. The chaser ignores it.
      if(['rush','echo','hush'].includes(cause)){
        if(warded.has(hit.id))continue;
        if(member[2].includes(ITEM_CODES.salt)){member[2]=member[2].replace(ITEM_CODES.salt,'');warded.add(hit.id);continue;}
      }
      member[1]=ELIMINATED;closetPressure.delete(hit.id);closetCooldown.delete(hit.id);}}
    if(!livingMembers(state).length){fail(cause,list.at(-1));return true;}
    return false;
  }
  function tick(dt, { ready = true, exposed = null, elapsed = dt, chaseReady = false, chaseExit = false, chaseCaught = null, rear = null } = {}) {
    if (['complete','failed'].includes(state.phase)) return;
    if(!livingMembers(state).length){fail('timeout');return;}
    elapsedMs = Math.min(604800000, elapsedMs + Math.max(0, Number.isFinite(elapsed) ? elapsed : 0)*1000);
    state.stats[0] = Math.round(elapsedMs);
    if(state.phase==='chase-intro'){
      if(chaseReady||state.time<2.5){state.time=Math.max(0,state.time-dt);if(state.time===0)state.phase='chase';}
      return;
    }
    if(state.phase==='chase'){
      state.time=Math.min(90,state.time+Math.max(0,dt));
      const hit=chaseCaught?.(state);
      if(casualties('chase',hit))return;
      if(state.time>=90){fail('timeout');return;}
      if(chaseExit){
        state.history+=String(state.opened);
        if(state.room===CHASE_END){state.stats[3]++;enter(CHASE_END+1);}
        else {state.room++;state.key=false;state.keyMethod=null;state.opened=0;}
      }
      return;
    }
    if (state.phase === 'waiting' && !ready) return;
    let remaining = Math.max(0, dt);
    // Preserve elapsed time across phase boundaries.
    while (remaining > 0 && ['waiting', 'warning', 'passing', 'rebound', 'opening'].includes(state.phase)) {
      const elapsed = Math.min(remaining, state.time);
      const hit=state.phase==='passing'&&exposed?.(state,state.time,state.time-elapsed);
      if (casualties(planRoom(state.seed, state.room, difficultyOf(state)).threat??'rush',hit)) {
        state.time = Math.max(0, state.time - elapsed);
        return;
      }
      if (remaining < state.time) {
        state.time -= remaining;
        return;
      }
      remaining -= state.time;
      state.time = 0;
      if (state.phase === 'opening') {
        if (state.room === ROOM_COUNT) state.phase = 'complete';
        else {
          state.history += String(state.opened);
          enter(state.room + 1);
        }
      } else if (state.phase === 'waiting' || state.phase === 'rebound') {
        state.phase = 'warning';
        delete state.rear;
        if (Number.isInteger(rear) && rear < threatStartRoom(state)) state.rear = Math.max(reachableRear(state), rear);
        state.time = warningTime(state);
      } else if (state.phase === 'warning') {
        state.phase = 'passing';
        if (Number.isInteger(rear) && rear < threatStartRoom(state)) state.rear = Math.max(reachableRear(state), rear);
        warded.clear();
        state.time = threatDuration(state);
      } else if (!exposed && casualties(planRoom(state.seed, state.room, difficultyOf(state)).threat??'rush',livingMembers(state).filter(([,hidden])=>!hidden).map(([id])=>({id})))) {
        return;
      } else if (state.pass + 1 < encounterPasses(state, planRoom(state.seed, state.room, difficultyOf(state)).threat)) {
        state.pass++;
        state.phase = 'rebound';
        state.time = difficultyOf(state) === 'hard' ? hardRepeatDelay(state.seed, state.room, state.attempt, state.pass) : 3;
      } else {
        if (planRoom(state.seed, state.room, difficultyOf(state)).threat === 'rush') {
          for (let n = Math.min(threatStartRoom(state), Math.max(firstRoom(state.room), state.room - 2)); n <= state.room; n++) state.broken=setRoomBit(state.broken,n);
        }
        state.stats[3]++;
        delete state.rear;
        state.phase = 'safe';
      }
    }
  }
  const snapshot = () => ({ ...state, time: Math.round(state.time * 100) / 100, stats: [...state.stats], ...(state.failure?{failure:[...state.failure]}:{}), party: state.party.map((m) => [...m]) });
  return { state, hurt, setDifficulty, join, remove, rename, act, predict, setBedHidden, updateClosetPressure, tick, canAdvance, snapshot };
}

export const validFailure=(f,min,max)=>Array.isArray(f)&&f.length===2&&Number.isInteger(f[0])&&f[0]>=min&&f[0]<=max&&['rush','echo','hush','chase','timeout','wound'].includes(f[1]);
export function validSnapshot(s) {
  return Boolean(s && Number.isInteger(s.seed) && s.seed >= 0 && s.seed <= 0xffffffff &&
    (s.difficulty===undefined||validDifficulty(s.difficulty)) && Number.isInteger(s.room) && s.room >= 1 && s.room <= ROOM_COUNT &&
    ['safe', 'waiting', 'warning', 'passing', 'rebound', 'opening', 'failed', 'complete','chase-intro','chase'].includes(s.phase) && (!isChasePhase(s.phase)||isChaseRoom(s.room)) &&
    Number.isFinite(s.time) && s.time >= 0 && s.time <= (isChasePhase(s.phase)||s.phase==='failed'&&isChaseRoom(s.room)?90:difficultyOf(s)==='hard'?40:13) &&
    (s.failure===undefined||s.phase==='failed'&&validFailure(s.failure,firstRoom(s.room),s.room)) &&
    (s.rear===undefined||Number.isInteger(s.rear)&&s.rear>=firstRoom(s.room)&&s.rear<=s.room) && (s.backOpen===undefined||typeof s.backOpen==='boolean') && typeof s.key === 'boolean' && (s.keyMethod===undefined||s.keyMethod===null||s.key&&['key','pick'].includes(s.keyMethod)) && Number.isInteger(s.opened) && s.opened >= 0 && s.opened <= 7 &&
    [1,...checkpointsFor(difficultyOf(s))].includes(s.start) && s.start <= s.room && Number.isSafeInteger(s.attempt) && s.attempt >= 0 &&
    (Number.isInteger(s.pass) && s.pass >= 0 && s.pass <= (difficultyOf(s) === 'hard' ? 2 : 1)) && typeof s.history === 'string' && /^[0-7]*$/.test(s.history) &&
    s.history.length === s.room - 1 && Number.isInteger(s.broken) && s.broken >= 0 && s.broken < LOOT_BASE && Array.isArray(s.party) && s.party.length > 0 && s.party.length <= MAX_PLAYERS &&
    s.party.every((m) => Array.isArray(m) && (m.length === 3 || m.length === 4 && Number.isInteger(m[3]) && m[3] >= 1 && m[3] <= rulesFor(difficultyOf(s)).hearts) && validInventory(m[2]) && typeof m[0] === 'string' &&
      m[0].length > 0 && m[0].length <= 64 && (m[1] === false || m[1] === ELIMINATED || m[1] === 2 || (isClosetHidden(m[1]) && closetRoom(m[1]) >= firstRoom(s.room) && closetRoom(m[1]) <= s.room && closetIndex(m[1]) < planRoom(s.seed, closetRoom(m[1]), difficultyOf(s)).closets))) &&
    validStats(s.stats) && s.stats[5] >= s.party.length && s.stats[5] <= MAX_PLAYERS &&
    typeof s.d === 'string' && s.d.length===ROOM_COUNT*2 && /^[0-9a-f]+$/.test(s.d) &&
    Number.isSafeInteger(s.c)&&s.c>=0&&s.c<LOOT_BASE &&
    Number.isSafeInteger(s.p)&&s.p>=0&&s.p<LOOT_BASE &&
    Number.isInteger(s.coins) && s.coins >= 0 && s.coins <= MAX_COINS && Number.isInteger(s.sold) && s.sold >= 0 && s.sold < SOLD_LIMIT &&
    Number.isSafeInteger(s.l) && s.l >= 0 && s.l < LOOT_BASE &&
    new Set(s.party.map(([id]) => id)).size === s.party.length &&
    new Set(s.party.map(([, v]) => v).filter(isClosetHidden)).size === s.party.filter(([, v]) => isClosetHidden(v)).length);
}

export function doorIsOpen(s, number) {
  return number < s.room || (number === s.room && s.phase === 'complete');
}

// Cleared progress and physical door state are different at a checkpoint.
export function checkpointDoorClosed(s){
 return s.start>1&&s.start-1>=firstRoom(s.room)&&s.backOpen!==true;
}
export function junctionBacktrack(s) {
  return s.room > 2 && isJunctionRoom(s.seed, s.room);
}
export function passageIsOpen(s,number){
 return doorIsOpen(s,number)&&!(number===s.start-1&&checkpointDoorClosed(s))&&!(number===s.room-2&&junctionBacktrack(s));
}

export function openedDrawers(s, number) {
  return number < s.room ? Number(s.history[number - 1] ?? 0) : number === s.room ? s.opened : 0;
}

export function walkableRooms(s) {
  return { first: firstRoom(s.room), last: Math.min(ROOM_COUNT, s.room) };
}

// A lying player may move freely. Cover is based on body overlap with the mattress,
// not on a latched interaction. A player fully outside the bed is exposed.
export function underBed(bounds, at, yaw, height, prone) {
  if (!bounds || prone < 0.9 || at.y > 0.12) return false;
  for (const part of [-0.49, -0.25, 0, 0.25, 0.49]) {
    const x = at.x + Math.sin(yaw) * height * part;
    const z = at.z + Math.cos(yaw) * height * part;
    if (x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ) return true;
  }
  return false;
}

export const threatDuration = s => (planRoom(s.seed, s.room, difficultyOf(s)).threat==='hush' ? 5.2 : PASS_TIME) * (1 + .25 * Math.max(0, s.room - 2 - threatStartRoom(s)));
// Accumulate a short stillness window; a single frame of releasing a key is not enough.
export function stillness(previous,position,dt){
  if(!position || !previous || !Number.isFinite(dt)||dt<=0||dt>1)return 0;
  const anchor=previous.anchor??previous;
  const step=Math.hypot(position.x-previous.x,position.y-previous.y,position.z-previous.z);
  const drift=Math.hypot(position.x-anchor.x,position.y-anchor.y,position.z-anchor.z);
  return step<=.025 && drift<=.055 ? Math.min(2,previous.still+dt) : 0;
}
export function threatExposes(kind,member,from,to){
  if(member.hidden||!member.at||!sweptThreatHits(member.at.z,from,to,kind==='hush'?1.7:1.25))return false;
  return kind!=='hush'||member.still<.65;
}
export function threatPosition(s, positions, time = s.time) {
  const first = positions[threatStartRoom(s) - 1];
  const last = positions[s.room - 1];
  const from = first.centre + first.depth / 2 - 0.4;
  const to = last.centre - last.depth / 2 + 0.4;
  const t = Math.max(0, Math.min(1, 1 - time / threatDuration(s)));
  return s.pass ? to + (from - to) * t : from + (to - from) * t;
}

export function sweptThreatHits(z, before, after, radius = 1.25) {
  return z >= Math.min(before, after) - radius && z <= Math.max(before, after) + radius;
}

// A floor-seated avatar fits beneath a sufficiently tall, wide desk. The
// actual seated pose and position, rather than an interaction, determine cover.
export function underDesk(bounds, at, height, seated, prone = 0, yaw = 0) {
  if (!bounds || at.y > 0.12 || !Number.isFinite(height) || height <= 0) return false;
  if (prone >= 0.9) return underBed(bounds, at, yaw, height, prone);
  if (seated < 0.9 || height * 0.70 > bounds.clearance) return false;
  return at.x >= bounds.minX + 0.12 && at.x <= bounds.maxX - 0.12 &&
    at.z >= bounds.minZ + 0.12 && at.z <= bounds.maxZ - 0.12;
}

export function validStats(s) {
  // Statistics are counters, not room indices. Do not reject runs when the
  // number of keys, encounters or available rooms changes.
  return Array.isArray(s) && s.length===6 && s.every(Number.isSafeInteger) && s.every((n,i)=>n>=(i===5?1:0));
}

// Closets that members other than self just entered or left, as closet codes.
export function othersClosetMoves(before, after, self) {
  return after.flatMap(([id, now]) => {
    const was = before.find(([member]) => member === id)?.[1];
    if (id === self || was === undefined || was === now) return [];
    // Being caught inside a closet is not a move through its doors.
    if (isClosetHidden(now)) return [now];
    return isClosetHidden(was) && !now ? [was] : [];
  });
}
