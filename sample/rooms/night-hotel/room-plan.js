import { placeRoomChain } from './world-map.js';
import { CORRIDOR } from './layout.js';

export const ROOM_COUNT = 50;
export const CHASE_START = 30, CHASE_END = 34;
export const CHECKPOINTS = [11,21,30,35,41];

// Lounges with a shop on the reception desk. 030 starts the chase, so it has none.
export const SHOP_GOODS = Object.freeze({ rooms: Object.freeze([11, 21, 35, 41]), slots: 5 });
export const isShopRoom = number => SHOP_GOODS.rooms.includes(number);
export function shopStock(seed, number) {
  if (!isShopRoom(number)) return [];
  const rng = random(seed ^ Math.imul(number, 0x2f6b4c1d));
  return ['battery', 'glowstick', rng() < .65 ? 'lockpick' : 'lighter', rng() < .5 ? 'watch' : 'salt', 'bandage'];
}

export const isChaseRoom = n => n>=CHASE_START&&n<=CHASE_END;

const TURN_WINDOWS=Object.freeze([[9,10],[12,13,15,17,19,20],[22,23,26,28,29],[36,37,39],[42,43,44,45,47,49]]);
// Independent roll: changing the topology must not change the loot RNG stream.
export function turnRooms(seed){return TURN_WINDOWS.map((rooms,i)=>rooms[Math.floor(random(seed^Math.imul(i+1,0x23a3b195))()*rooms.length)]);}
export const roomDepth = (layout) => ({ turn:9, finale: 15, chase: 12, reception: 9, bedroom: 8, library: 10, gallery: 9, storage: 7.6, maze: 12, ballroom: 15, corridor: CORRIDOR.depth * 3 })[layout];
export const roomWidth = (layout) => layout === 'corridor' ? CORRIDOR.width : ['ballroom','finale'].includes(layout) ? 10.4 : 6.4;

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

export const FIRST_THREAT_ROOM = 4; // 怪異が初めて現れる部屋
export function planRoom(seed, number) {
  const rng = random(seed ^ Math.imul(number, 0x9e3779b9));
  const safe = CHECKPOINTS.includes(number);
  const layout = number === 1 || safe ? 'reception' : number === 2 ? 'bedroom' : number === 3 ? 'gallery' :
    [6, 16, 25, 38, 46].includes(number) ? 'corridor' : [8, 18, 27, 40, 48].includes(number) ? 'ballroom' : number === 5 || rng() < 0.24 ? 'maze' : LAYOUTS[1 + Math.floor(rng() * 4)];
  const keyDrawer = number > 3 && !safe && (number === ROOM_COUNT || layout === 'ballroom' || rng() < 0.58) ? Math.floor(rng() * 3) : -1;
  const threat = number <= 3 || safe ? null : number === ROOM_COUNT ? 'echo' :
    number === FIRST_THREAT_ROOM ? 'rush' : rng() < 0.48 ? (rng() < 0.50 ? 'rush' : 'echo') : null;
  const plan = {
    seed,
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
  // Separate rolls preserve the established room and loot layouts.
  const rare = random(seed ^ Math.imul(number, 0x1b56c4e9))();
  if(plan.loot==='lighter' && rare<.35)plan.loot='watch';
  else if(plan.chest && plan.loot==='lockpick' && rare<.2)plan.loot='salt';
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

// Independent seed roll; does not change existing room, loot or threat rolls.
export function branchDoors(seed,number,layout){
 const chaseBranch = number === chaseTurnRoom(seed);
 if(!chaseBranch&&(number<4||number>=ROOM_COUNT||isChaseRoom(number)||CHECKPOINTS.includes(number)||!['bedroom','gallery','library','maze'].includes(layout)))return {exit:0,decoy:null};
 const roll=random(seed^Math.imul(number,0x517cc1b7));
 if(!chaseBranch&&roll()>=.08)return {exit:0,decoy:null};
 const exit=roll()<.5?-1.55:1.55;
 return {exit,decoy:-exit};
}
// Keep the two mandatory underpasses straight; vary the actual side exit elsewhere.
export function chaseTurnRoom(seed) {
  const rooms = [30, 32, 34];
  return rooms[Math.floor(random(seed ^ 0x3b7386a5)() * rooms.length)];
}
// Asked every frame, while placing the whole chain takes milliseconds: keep the last seed's answer.
let junctions = { seed: null, rooms: new Set() };
export function isJunctionRoom(seed, number) {
  if (junctions.seed !== seed)
    junctions = { seed, rooms: new Set(roomPositions(seed).flatMap((p, i) => (p.junction ? [i + 1] : []))) };
  return junctions.rooms.has(number);
}
// Rooms share a threshold; there is one actual door, on the preceding room.
export function roomPositions(seed) {
  let rear = 4.5;
  const chaseTurn = chaseTurnRoom(seed);
  return placeRoomChain(Array.from({ length: ROOM_COUNT }, (_, index) => {
    const plan = planRoom(seed, index + 1);
    const depth = roomDepth(plan.layout);
    const centre = rear - depth / 2;
    rear -= depth;
    const branch=branchDoors(seed,index+1,plan.layout);
    const turn=plan.layout==='turn';
    const exitX=turn?plan.mirror*1.95:branch.exit;
    const junction=turn&&random(seed^Math.imul(index+1,0x6ac690c5))()<.18;
    return {centre,depth,width:roomWidth(plan.layout),entryX:0,exitX,decoyX:branch.decoy,mirror:plan.mirror,turn,junction,chaseTurn:index+1===chaseTurn};
  }));
}
