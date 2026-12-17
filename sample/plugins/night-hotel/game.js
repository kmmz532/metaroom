import { placeRoomChain } from './world-map.js';
import { CORRIDOR } from './layout.js';

export const ROOM_COUNT = 50;
export const CHASE_START = 30, CHASE_END = 34;
export const CHECKPOINTS = [11,21,30,35,41];
export const FINALE_CIRCUITS = 3;
export const isChaseRoom = n => n>=CHASE_START&&n<=CHASE_END;
export const isChasePhase = phase => phase==='chase-intro'||phase==='chase';
export const hasRoomBit = (mask,room) => Math.floor(mask/2**(room-1))%2===1;
export const setRoomBit = (mask,room,on=true) => hasRoomBit(mask,room)===on?mask:mask+(on?1:-1)*2**(room-1);
export const chasePosition = (positions,elapsed) => positions[CHASE_START-1].centre+positions[CHASE_START-1].depth/2+7-2.25*elapsed;
export const DIFFICULTIES = ['classic','hard'];
export const difficultyOf = s => s?.difficulty ?? 'classic';
export const validDifficulty = value => DIFFICULTIES.includes(value);
export const warningTime = (s) => difficultyOf(s)==='hard' ? (s.pass?2.5:5) : (s.pass?3.5:7);
export const searchHintDelay = s => difficultyOf(s)==='hard' ? 90 : 60;
export const MAX_PLAYERS = 4;
// Party slot 1: false = active, 1 = eliminated, 2 = under furniture, 3+ = wardrobe.
export const ELIMINATED = 1;
export const isEliminated = (s,id) => s?.party?.some(m=>m[0]===id&&m[1]===ELIMINATED)??false;
export const livingMembers = s => s.party.filter(m=>m[1]!==ELIMINATED);
export const BACKTRACK = 4;
export const PASS_TIME = 3.6;
export const CLOSET_PRESSURE = Object.freeze({ warning: 32, eject: 42, cooldown: 3 });
export const threatStartRoom = (s) => Math.max(s.start, firstRoom(s.room), s.room - 2);
export const checkpoint = room => [1,...CHECKPOINTS].filter(n=>n<=room).at(-1)??1;
export const firstRoom = (frontier) => Math.max(1, frontier - BACKTRACK);
const TURN_WINDOWS=Object.freeze([[9,10],[12,13,15,17,19,20],[22,23,26,28,29],[36,37,39],[42,43,44,45,47,49]]);
// Independent roll: changing the topology must not change the loot RNG stream.
export function turnRooms(seed){return TURN_WINDOWS.map((rooms,i)=>rooms[Math.floor(random(seed^Math.imul(i+1,0x23a3b195))()*rooms.length)]);}
export const roomDepth = (layout) => ({ turn:9, finale: 15, chase: 12, reception: 9, bedroom: 8, library: 10, gallery: 9, storage: 7.6, maze: 12, ballroom: 15, corridor: CORRIDOR.depth * 3 })[layout];
export const roomWidth = (layout) => layout === 'corridor' ? CORRIDOR.width : ['ballroom','finale'].includes(layout) ? 10.4 : 6.4;
export const closetCode = (room, index) => 3 + (room - 1) * 4 + index;
export const isClosetHidden = (value) => Number.isInteger(value) && value >= 3 && value <= closetCode(ROOM_COUNT, 3);
export const closetIndex = (value) => (value - 3) % 4;
export const closetRoom = (value) => Math.floor((value - 3) / 4) + 1;
const LOOT_BASE = 2 ** ROOM_COUNT;
export const chestOpen=(s,room)=>hasRoomBit(s.c,room);
export const powerRestored = (s,room) => hasRoomBit(s.p,room);
export const roomUnpowered = (s,plan,room) => hasRoomBit(s.broken,room) || (plan.dark && !powerRestored(s,room));
export const lootAccessible = (s,plan,room) => Boolean(plan.loot && (!plan.chest || chestOpen(s,room)) && (plan.lootDrawer < 0 || (openedDrawers(s,room) & (1 << plan.lootDrawer))));
export const INVENTORY_CAPACITY = 5;
export const inventoryOf = (s,id) => s.party.find(m=>m[0]===id)?.[2] ?? '';
export const lockpickCount = (s,id) => (id === undefined ? s.party.map(m=>m[2]).join('') : inventoryOf(s,id)).split('P').length-1;
export const validInventory = value => typeof value === 'string' && /^F[PL]{0,4}$/.test(value) && value.split('L').length<=2;
export const lockpickTaken = (s, room) => hasRoomBit(s.l,room);
export const roomId = (number) => `night-hotel-${number}`;
export const doorNumber = (number) => String(number).padStart(3, '0');
export const LAYOUTS = ['reception', 'bedroom', 'library', 'gallery', 'storage'];

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function planRoom(seed, number) {
  const rng = random(seed ^ Math.imul(number, 0x9e3779b9));
  const safe = CHECKPOINTS.includes(number);
  const layout = number === 1 || safe ? 'reception' : number === 2 ? 'bedroom' : number === 3 ? 'gallery' :
    [6, 16, 25, 38, 46].includes(number) ? 'corridor' : [8, 18, 27, 40, 48].includes(number) ? 'ballroom' : number === 5 || rng() < 0.24 ? 'maze' : LAYOUTS[1 + Math.floor(rng() * 4)];
  const keyDrawer = number > 3 && !safe && (number === ROOM_COUNT || layout === 'ballroom' || rng() < 0.58) ? Math.floor(rng() * 3) : -1;
  const threat = number <= 3 || safe ? null : number === ROOM_COUNT ? 'echo' :
    number === 4 ? 'rush' : rng() < 0.48 ? (rng() < 0.50 ? 'rush' : 'echo') : null;
  const plan = {
    decorSeed:(seed^Math.imul(number,0x27d4eb2d))>>>0,
    layout, keyDrawer, threat,
    delay: 5 + rng() * 5,
    dark: number > 3 && !safe && rng() < (number > 20 ? 0.45 : 0.28),
    mirror: rng() < 0.5 ? -1 : 1,
    battery: number === 1 || safe || rng() < 0.36,
    tableZ: layout === 'maze' ? 1.8 : Math.floor(rng() * 3) - 1,
    tint: Math.floor(rng() * 3),
    closets: layout === 'ballroom' || layout === 'corridor' ? 4 : number <= 3 || safe ? 1 : threat ? 2 + Math.floor(rng() * 2) : 1 + Math.floor(rng() * 2),
    loot: number <= 3 ? (number === 2 ? 'glowstick' : null) : rng() < 0.34 ? 'lockpick' : rng() < 0.32 ? 'lighter' : rng() < 0.55 ? 'glowstick' : null
  };
  plan.keyPlace = keyDrawer >= 0 ? ['drawer', 'desk', 'shelf', 'crate'][Math.floor(rng() * 4)] : null;
  plan.surfaceSide = rng() < 0.5 ? -1 : 1;
  if (layout === 'corridor') {
    plan.mirror = 1;
    plan.tableZ = 1.65;
    plan.dark = false;
    plan.sideLocked = Math.floor(rng() * 6);
    plan.sideKeyRoom = (plan.sideLocked + 1 + Math.floor(rng() * 5)) % 6;
    plan.keyPlace = 'side';
    plan.keySide = rng() < 0.72 ? plan.sideLocked : Math.floor(rng() * 6);
    plan.delay += 3;
  }
  plan.chest = Boolean(['lockpick','lighter'].includes(plan.loot) && number > 3 && rng() < 0.42);
  if (plan.keyPlace !== 'drawer') plan.keyDrawer = -1;
  const drawers = [0,1,2].filter(i=>i!==plan.keyDrawer);
  plan.lootDrawer = plan.loot && !plan.chest && number > 3 && rng()<0.42 ? drawers[Math.floor(rng()*drawers.length)] : -1;
  plan.powerPanel = number > 3 && !safe && (number===9 || number===19 || number===28 || rng()<0.30);
  // A separate seeded roll preserves the established room and loot layouts.
  if(number===14 || number===24 || (number>14 && number<ROOM_COUNT && !safe && plan.threat==='rush' && random(seed ^ Math.imul(number,0x85ebca6b))()<.22))plan.threat='hush';
  if(isChaseRoom(number))Object.assign(plan,{layout:'chase',threat:null,keyPlace:null,keyDrawer:-1,closets:0,battery:false,loot:null,lootDrawer:-1,chest:false,powerPanel:false,dark:false,tableZ:0});
  // Geometry variation must not silently remove hiding places, power or key mechanics.
  if(turnRooms(seed).includes(number))Object.assign(plan,{layout:'turn',tableZ:2.1});
  // A small service-room objective, independent of difficulty. No new state field.
  if(number===7 || number===45&&plan.layout!=='turn')Object.assign(plan,{layout:'storage',lever:true,keyPlace:null,keyDrawer:-1,tableZ:0,powerPanel:false});
  if(number===ROOM_COUNT)Object.assign(plan,{layout:'finale',threat:'echo',keyPlace:null,keyDrawer:-1,closets:4,mirror:1,tableZ:0,powerPanel:false,loot:null,lootDrawer:-1,chest:false,dark:false});
  return plan;
}

export const sideSlots = () => Array.from({ length: 6 }, (_, index) => ({
  index, side: index % 2 ? -1 : 1, z: CORRIDOR.depth * (1 - Math.floor(index / 2))
}));
export const sideState = (s, room) => parseInt(s.d.slice((room - 1) * 2, room * 2), 16) || 0;
export const circuitOn = (s,index,room=ROOM_COUNT) => Boolean(sideState(s,room)&(1<<index));
export const objectiveReady = (s,plan=planRoom(s.seed,s.room),room=s.room) => !plan.lever||circuitOn(s,0,room);
export const finaleCount = s => Array.from({length:FINALE_CIRCUITS},(_,i)=>circuitOn(s,i)).filter(Boolean).length;
export const finaleReady = s => s.room!==ROOM_COUNT || finaleCount(s)===FINALE_CIRCUITS;
export const sideOpen = (s, room, index) => Boolean(sideState(s, room) & (1 << index));
export const sideKeyTaken = (s, room) => Boolean(sideState(s, room) & 64);
export const sideUnlocked = (s, room) => Boolean(sideState(s, room) & 128);
export const keyAccessible = (s, plan, room) => Boolean(plan.keyPlace &&
  (plan.keyPlace !== 'drawer' || openedDrawers(s, room) & (1 << plan.keyDrawer)) &&
  (plan.keyPlace !== 'side' || plan.keySide !== plan.sideLocked || sideUnlocked(s, room)));

const isActive = (phase) => !['failed', 'complete', 'opening'].includes(phase);

export function createRun(seed, leader, start = 1, attempt = 0, difficulty = 'classic') {
  const state = { seed: seed >>> 0, difficulty:validDifficulty(difficulty)?difficulty:'classic', room: 1, phase: 'safe', time: 0, key: false, keyMethod: null, backOpen:false, opened: 0, pass: 0, history: '0'.repeat(start - 1), broken: 0, start, attempt, l: 0, c: 0, p: 0, d: '00'.repeat(ROOM_COUNT), stats: [0,0,0,0,0,1], party: [[leader, false, 'F']] };
  // Elapsed milliseconds, exit keys, guest keys, encounters survived, lockpicks spent, peak party.
  let elapsedMs = 0;
  const closetPressure = new Map();
  const closetCooldown = new Map();
  function enter(number) {
    closetPressure.clear();
    closetCooldown.clear();
    const plan = planRoom(state.seed, number);
    Object.assign(state, { room: number, phase: isChaseRoom(number)?'chase-intro':plan.threat ? 'waiting' : 'safe', time: isChaseRoom(number)?2.5:plan.threat ? plan.delay : 0,
      key: false, keyMethod:null, opened: 0, pass: 0 });
    for (const member of state.party) if(member[1]!==ELIMINATED||CHECKPOINTS.includes(number)) member[1] = false;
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
  const canAdvance = () => state.phase === 'safe' && livingMembers(state).length>0 && !livingMembers(state).some(([, hidden]) => hidden) &&
    (!planRoom(state.seed, state.room).keyPlace || state.key) && finaleReady(state) && objectiveReady(state);
  function act(id, kind, index, room = state.room) {
    const member = memberOf(id);
    if (!member || member[1]===ELIMINATED || !isActive(state.phase) || isChasePhase(state.phase)) return false;
    if (kind === 'hide' || kind === 'hide-bed') {
      if (member[1] || (kind==='hide' && (closetCooldown.get(id)??0)>0)) return false;
      if (kind === 'hide-bed' && planRoom(state.seed, room).layout !== 'bedroom') return false;
      if (kind === 'hide-bed') member[1] = 2;
      else {
        const slot = index ?? 0;
        if (!Number.isInteger(room) || room < firstRoom(state.room) || room > state.room ||
          !Number.isInteger(slot) || slot < 0 || slot >= planRoom(state.seed, room).closets) return false;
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
      return true;
    }
    if (kind === 'discard-lighter') {
      if (!member[2].includes('L')) return false;
      member[2]=member[2].replace('L','');
      return true;
    }
    if (kind === 'restore-power') {
      if(state.phase!=='safe'||!Number.isInteger(room)||room<Math.max(state.start,firstRoom(state.room))||room>state.room)return false;
      const plan=planRoom(state.seed,room);
      if(!plan.powerPanel||!roomUnpowered(state,plan,room))return false;
      state.p=setRoomBit(state.p,room);
      state.broken=setRoomBit(state.broken,room,false);
      return true;
    }
    if (kind === 'chest') {
      if(!Number.isInteger(room)||room<Math.max(state.start,firstRoom(state.room))||room>state.room||!planRoom(state.seed,room).chest||chestOpen(state,room))return false;
      state.c=setRoomBit(state.c,room);
      return true;
    }
    if (kind === 'lockpick' || kind === 'lighter') {
      if (!Number.isInteger(room) || room < Math.max(state.start, firstRoom(state.room)) || room > state.room ||
        planRoom(state.seed, room).loot !== kind || !lootAccessible(state,planRoom(state.seed,room),room) || lockpickTaken(state, room) || member[2].length >= INVENTORY_CAPACITY ||
        (kind==='lighter' && member[2].includes('L'))) return false;
      member[2] += kind==='lockpick'?'P':'L';
      state.l=setRoomBit(state.l,room);
      return true;
    }
    if (['side-key', 'side-open', 'side-close', 'side-pick'].includes(kind)) {
      if (!Number.isInteger(room) || room < Math.max(state.start, firstRoom(state.room)) || room > state.room) return false;
      const plan = planRoom(state.seed, room);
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
      const count=room===ROOM_COUNT?FINALE_CIRCUITS:planRoom(state.seed,room).lever?1:0;
      if(state.phase!=='safe'||!Number.isInteger(index)||index<0||index>=count||circuitOn(state,index,room))return false;
      const mask=sideState(state,room)|(1<<index);
      state.d=state.d.slice(0,(room-1)*2)+mask.toString(16).padStart(2,'0')+state.d.slice(room*2);
      return true;
    }
    if (kind === 'pick-lock') {
      if (state.phase !== 'safe' || state.key || !planRoom(state.seed, room).keyPlace || lockpickCount(state,id) === 0) return false;
      member[2]=member[2].replace('P','');
      state.stats[4]++;
      state.key = true;state.keyMethod='pick';
      return true;
    }
    if (kind === 'key') {
      if (state.key || !keyAccessible(state, planRoom(state.seed, state.room), room)) return false;
      state.key = true;state.keyMethod='key';
      state.stats[1]++;
      return true;
    }
    if(kind==='wrong-door'&&difficultyOf(state)==='hard'){
      if(hasRoomBit(state.broken,room))return false;
      const layout=roomPositions(state.seed)[room-1];
      const count=layout.junction?2:layout.decoyX!==null?1:0;
      if(!Number.isInteger(index)||index<0||index>=count)return false;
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
    for(const hit of list){const member=memberOf(hit.id);if(member&&member[1]!==ELIMINATED){member[1]=ELIMINATED;closetPressure.delete(hit.id);closetCooldown.delete(hit.id);}}
    if(!livingMembers(state).length){fail(cause,list.at(-1));return true;}
    return false;
  }
  function tick(dt, { ready = true, exposed = null, elapsed = dt, chaseReady = false, chaseExit = false, chaseCaught = null } = {}) {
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
      if (casualties(planRoom(state.seed,state.room).threat??'rush',hit)) {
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
        state.time = warningTime(state);
      } else if (state.phase === 'warning') {
        state.phase = 'passing';
        state.time = threatDuration(state);
      } else if (!exposed && casualties(planRoom(state.seed,state.room).threat??'rush',livingMembers(state).filter(([,hidden])=>!hidden).map(([id])=>({id})))) {
        return;
      } else if (planRoom(state.seed, state.room).threat === 'echo' && state.pass === 0) {
        state.pass = 1;
        state.phase = 'rebound';
        state.time = 3;
      } else {
        if (planRoom(state.seed, state.room).threat === 'rush') {
          for (let n = Math.max(firstRoom(state.room), state.room - 2); n <= state.room; n++) state.broken=setRoomBit(state.broken,n);
        }
        state.stats[3]++;
        state.phase = 'safe';
      }
    }
  }
  const snapshot = () => ({ ...state, time: Math.round(state.time * 100) / 100, stats: [...state.stats], ...(state.failure?{failure:[...state.failure]}:{}), party: state.party.map((m) => [...m]) });
  return { state, setDifficulty, join, remove, rename, act, setBedHidden, updateClosetPressure, tick, canAdvance, snapshot };
}

export const validFailure=(f,min,max)=>Array.isArray(f)&&f.length===2&&Number.isInteger(f[0])&&f[0]>=min&&f[0]<=max&&['rush','echo','hush','chase','timeout'].includes(f[1]);
export function validSnapshot(s) {
  return Boolean(s && Number.isInteger(s.seed) && s.seed >= 0 && s.seed <= 0xffffffff &&
    (s.difficulty===undefined||validDifficulty(s.difficulty)) && Number.isInteger(s.room) && s.room >= 1 && s.room <= ROOM_COUNT &&
    ['safe', 'waiting', 'warning', 'passing', 'rebound', 'opening', 'failed', 'complete','chase-intro','chase'].includes(s.phase) && (!isChasePhase(s.phase)||isChaseRoom(s.room)) &&
    Number.isFinite(s.time) && s.time >= 0 && s.time <= (isChasePhase(s.phase)||s.phase==='failed'&&isChaseRoom(s.room)?90:13) &&
    (s.failure===undefined||s.phase==='failed'&&validFailure(s.failure,firstRoom(s.room),s.room)) &&
    (s.backOpen===undefined||typeof s.backOpen==='boolean') && typeof s.key === 'boolean' && (s.keyMethod===undefined||s.keyMethod===null||s.key&&['key','pick'].includes(s.keyMethod)) && Number.isInteger(s.opened) && s.opened >= 0 && s.opened <= 7 &&
    [1,...CHECKPOINTS].includes(s.start) && s.start <= s.room && Number.isSafeInteger(s.attempt) && s.attempt >= 0 &&
    (s.pass === 0 || s.pass === 1) && typeof s.history === 'string' && /^[0-7]*$/.test(s.history) &&
    s.history.length === s.room - 1 && Number.isInteger(s.broken) && s.broken >= 0 && s.broken < LOOT_BASE && Array.isArray(s.party) && s.party.length > 0 && s.party.length <= MAX_PLAYERS &&
    s.party.every((m) => Array.isArray(m) && m.length === 3 && validInventory(m[2]) && typeof m[0] === 'string' &&
      m[0].length > 0 && m[0].length <= 64 && (m[1] === false || m[1] === ELIMINATED || m[1] === 2 || (isClosetHidden(m[1]) && closetRoom(m[1]) >= firstRoom(s.room) && closetRoom(m[1]) <= s.room && closetIndex(m[1]) < planRoom(s.seed, closetRoom(m[1])).closets))) &&
    validStats(s.stats) && s.stats[5] >= s.party.length &&
    typeof s.d === 'string' && s.d.length===ROOM_COUNT*2 && /^[0-9a-f]+$/.test(s.d) &&
    Number.isSafeInteger(s.c)&&s.c>=0&&s.c<LOOT_BASE &&
    Number.isSafeInteger(s.p)&&s.p>=0&&s.p<LOOT_BASE &&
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
export function passageIsOpen(s,number){
 return doorIsOpen(s,number)&&!(number===s.start-1&&checkpointDoorClosed(s));
}

export function openedDrawers(s, number) {
  return number < s.room ? Number(s.history[number - 1] ?? 0) : number === s.room ? s.opened : 0;
}

export function walkableRooms(s) {
  return { first: firstRoom(s.room), last: Math.min(ROOM_COUNT, s.room) };
}

// Independent seed roll; does not change existing room, loot or threat rolls.
export function branchDoors(seed,number,layout){
 if(number!==32&&(number<4||number>=ROOM_COUNT||isChaseRoom(number)||CHECKPOINTS.includes(number)||!['bedroom','gallery','library','maze'].includes(layout)))return {exit:0,decoy:null};
 const roll=random(seed^Math.imul(number,0x517cc1b7));
 if(number!==32&&roll()>=.08)return {exit:0,decoy:null};
 const exit=roll()<.5?-1.55:1.55;
 return {exit,decoy:-exit};
}
// Rooms share a threshold; there is one actual door, on the preceding room.
export function roomPositions(seed) {
  let rear = 4.5;
  return placeRoomChain(Array.from({ length: ROOM_COUNT }, (_, index) => {
    const plan = planRoom(seed, index + 1);
    const depth = roomDepth(plan.layout);
    const centre = rear - depth / 2;
    rear -= depth;
    const branch=branchDoors(seed,index+1,plan.layout);
    const turn=plan.layout==='turn';
    const exitX=turn?plan.mirror*1.95:branch.exit;
    const junction=turn&&random(seed^Math.imul(index+1,0x6ac690c5))()<.18;
    return {centre,depth,width:roomWidth(plan.layout),entryX:0,exitX,decoyX:branch.decoy,mirror:plan.mirror,turn,junction,chaseTurn:index+1===32};
  }));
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

export const threatDuration = s => planRoom(s.seed,s.room).threat==='hush' ? 5.2 : PASS_TIME;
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
  return Array.isArray(s) && s.length===6 && s.every(Number.isSafeInteger) && s.every((n,i)=>n>=(i===5?1:0)&&n<=[604800000,ROOM_COUNT,5,ROOM_COUNT,ROOM_COUNT,4][i]);
}

// Closets that members other than self just entered or left, as closet codes.
export function othersClosetMoves(before, after, self) {
  return after.flatMap(([id, now]) => {
    const was = before.find(([member]) => member === id)?.[1];
    if (id === self || was === undefined || was === now) return [];
    // Being caught inside a closet is not a move through its doors.
    if (isClosetHidden(now)) return [now];
    return isClosetHidden(was) && now === 0 ? [was] : [];
  });
}
