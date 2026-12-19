import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRun, isEliminated, livingMembers, validSnapshot, doorIsOpen, openedDrawers, firstRoom, checkpoint, underBed, threatPosition, sweptThreatHits, PASS_TIME, closetCode, lockpickCount, lockpickTaken, sideOpen, sideKeyTaken, sideUnlocked, underDesk, chestOpen, CLOSET_PRESSURE, lootAccessible, roomUnpowered, powerRestored, threatDuration, stillness, threatExposes, circuitOn, finaleCount, finaleReady, objectiveReady } from '../plugins/night-hotel/game.js';
import { planRoom, ROOM_COUNT, roomPositions, roomWidth, chaseTurnRoom } from '../rooms/night-hotel/room-plan.js';

function advance(run) {
  const s = run.state;
  if(s.phase==='chase-intro')run.tick(3,{chaseReady:true});
  if(s.phase==='chase'){run.tick(1,{chaseExit:true});return;}
  const plan = planRoom(s.seed, s.room);
  if (plan.keyPlace === 'drawer') {
    assert.equal(run.act('host', 'key'), false);
    assert.equal(run.act('host', 'drawer', plan.keyDrawer), true);
  }
  if (plan.layout === 'corridor') {
    assert.equal(run.act('host', 'side-open', plan.sideLocked), false);
    assert.equal(run.act('host', 'side-key'), true);
    assert.equal(run.act('host', 'side-open', plan.sideLocked), true);
  }
  if (plan.keyPlace) assert.equal(run.act('guest', 'key'), true);
  if (s.phase !== 'safe') {
    run.act('host', 'hide');
    run.act('guest', 'hide', 1);
    run.tick(40);
    assert.equal(s.phase, 'safe');
    run.act('host', 'unhide');
    run.act('guest', 'unhide');
  }
  if(plan.lever)assert.equal(run.act('host','circuit',0),true);
  if(s.room===ROOM_COUNT)for(let n=0;n<3;n++)assert.equal(run.act('host','circuit',n),true);
  assert.equal(run.act('host', 'door'), true);
  run.tick(0.8);
}

test('seeded plans are reproducible and contain multiple layouts', () => {
  const plans = Array.from({ length: ROOM_COUNT }, (_, i) => planRoom(42, i + 1));
  assert.deepEqual(plans, Array.from({ length: ROOM_COUNT }, (_, i) => planRoom(42, i + 1)));
  assert.notDeepEqual(plans, Array.from({ length: ROOM_COUNT }, (_, i) => planRoom(43, i + 1)));
  assert.ok(new Set(plans.map((p) => p.layout)).size >= 3);
});

test('party shares keys and completes all rooms including echo', () => {
  const run = createRun(42, 'host');
  assert.equal(run.join('guest'), true);
  for (let i = 1; i <= ROOM_COUNT; i++) advance(run);
  assert.equal(run.state.phase, 'complete');
  assert.equal(validSnapshot(run.snapshot()), true);
});

test('one exposed party member is eliminated, the survivor can advance, and checkpoints revive the party', () => {
  const run = createRun(42, 'host');
  run.join('guest');
  advance(run);
  advance(run);
  advance(run);
  assert.equal(run.state.room, 4);
  run.act('host', 'hide');
  run.tick(30);
  assert.equal(run.state.phase, 'safe');
  assert.ok(isEliminated(run.state,'guest'));
  assert.equal(run.act('guest','unhide'),false);
  assert.equal(run.setBedHidden('guest',false),false);
  assert.ok(validSnapshot(run.snapshot()));
  assert.ok(run.act('host','unhide'));
  while(run.state.room<11){
    const plan=planRoom(run.state.seed,run.state.room);
    if(plan.keyPlace==='drawer')run.act('host','drawer',plan.keyDrawer);
    if(plan.layout==='corridor'){
      run.act('host','side-key');run.act('host','side-open',plan.sideLocked);
    }
    if(plan.keyPlace&&!run.state.key)assert.ok(run.act('host','key'));
    run.tick(40,{exposed:()=>[]});
    if(plan.lever)assert.ok(run.act('host','circuit',0));
    assert.ok(run.act('host','door'));
    run.tick(.8);
    if(run.state.room<11)assert.ok(isEliminated(run.state,'guest'));
  }
  assert.equal(run.state.room,11);
  assert.equal(livingMembers(run.state).length,2);
  assert.ok(validSnapshot(run.snapshot()));
});

test('echo has a second pass and only exposes the unprotected member', () => {
  const run = createRun(42, 'host');
  run.join('guest');
  while (run.state.room < ROOM_COUNT) advance(run);
  assert.equal(run.act('host', 'hide', 0), true);
  assert.equal(run.act('guest', 'hide', 1), true);
  run.tick(run.state.time + 7 + PASS_TIME + 0.01);
  assert.equal(run.state.phase, 'rebound');
  run.act('guest', 'unhide');
  run.tick(20);
  assert.equal(run.state.phase, 'safe');
  assert.ok(isEliminated(run.state,'guest'));
  assert.equal(isEliminated(run.state,'host'),false);
});

test('party cap, invalid actions, disconnect and snapshot validation', () => {
  const run = createRun(123, 'host');
  for (const id of ['a', 'b', 'c']) assert.equal(run.join(id), true);
  assert.equal(run.join('d'), false);
  assert.equal(run.act('unknown', 'door'), false);
  assert.equal(run.act('host', 'drawer', 3), false);
  run.remove('a');
  assert.equal(run.join('d'), true);
  assert.equal(validSnapshot(run.snapshot()), true);
  assert.equal(validSnapshot({ ...run.snapshot(), room: 100 }), false);
  assert.ok(JSON.stringify({seq: 1000, s: {...run.snapshot(), party: Array.from({length: 4}, (_, i) => [String(i).repeat(64), false, 'FPPPL'])}}).length <= 896);
});

test('open doors and searched drawers persist across rooms', () => {
  const run = createRun(42, 'host');
  run.join('guest');
  run.act('host', 'drawer', 0);
  advance(run);
  assert.equal(doorIsOpen(run.state, 1), true);
  assert.equal(doorIsOpen(run.state, 2), false);
  assert.equal(openedDrawers(run.state, 1), 1);
  assert.equal(validSnapshot(run.snapshot()), true);
});

test('adjacent thresholds match, with five recent rooms', () => {
  const positions = roomPositions(42);
  for (let i = 1; i < positions.length; i++) {
    const prev = positions[i - 1];
    const next = positions[i];
    assert.ok(Math.abs(prev.centre - prev.depth / 2 - (next.centre + next.depth / 2)) < 1e-9);
  }
  assert.equal(firstRoom(4), 1);
  assert.equal(firstRoom(8), 4);
});

test('drawers can be closed, reopened and toggled in previous rooms', () => {
  const run = createRun(42, 'host');
  assert.equal(run.act('host', 'drawer', 0), true);
  assert.equal(run.act('host', 'drawer-close', 0), true);
  assert.equal(run.state.opened, 0);
  assert.equal(run.act('host', 'drawer', 0), true);
  assert.equal(run.act('host', 'door'), true);
  run.tick(0.8);
  assert.equal(openedDrawers(run.state, 1), 1);
  assert.equal(run.act('host', 'drawer-close', 0, 1), true);
  assert.equal(openedDrawers(run.state, 1), 0);
  assert.equal(run.act('host', 'drawer', 0, 1), true);
  assert.equal(openedDrawers(run.state, 1), 1);
  assert.equal(validSnapshot(run.snapshot()), true);
});

test('checkpoints, simple opening rooms, maze and bed hiding', () => {
  assert.equal(ROOM_COUNT, 50);
  for (let n = 1; n <= 3; n++) {
    assert.equal(planRoom(42, n).threat, null);
    assert.equal(planRoom(42, n).keyDrawer, -1);
  }
  assert.equal(planRoom(42, 5).layout, 'maze');
  assert.equal(checkpoint(10), 1);
  assert.equal(checkpoint(11), 11);
  assert.equal(checkpoint(30), 30);
  const run = createRun(42, 'host', 21, 1);
  assert.equal(run.state.phase, 'safe');
  assert.equal(run.state.history.length, 20);
  assert.equal(validSnapshot(run.snapshot()), true);
  assert.equal(run.act('host', 'hide-bed'), false);
  const early = createRun(42, 'host');
  early.act('host', 'door');
  early.tick(0.8);
  assert.equal(early.act('host', 'hide-bed'), true);
  assert.equal(early.state.party[0][1], 2);
  assert.equal(early.act('host', 'unhide'), true);
});

test('bed cover follows crawling position, not an interaction latch', () => {
  const bounds = { minX: -1, maxX: 1, minZ: -1.1, maxZ: 1.1 };
  assert.equal(underBed(bounds, {x: 0, y: 0, z: 0}, 0, 1.6, 1), true);
  assert.equal(underBed(bounds, {x: 0, y: 0, z: 0}, 0, 1.6, 0), false);
  assert.equal(underBed(bounds, {x: 0, y: 0, z: 1.6}, 0, 1.6, 1), true);
  assert.equal(underBed(bounds, {x: 0, y: 0, z: 2}, 0, 1.6, 1), false);
  const run = createRun(42, 'host');
  assert.equal(run.setBedHidden('host', true), true);
  assert.equal(run.setBedHidden('host', false), true);
  assert.equal(run.state.party[0][1], false);
});

test('lobby doorway is open through wall spans', async () => {
  const { HOTEL_ENTRANCE } = await import('../rooms/lobby/doorway.js');
  const { wallSpans, DOOR_OPENING } = await import('../rooms/doorway.js');
  const spans = wallSpans(-4, 4, HOTEL_ENTRANCE.x, DOOR_OPENING.width);
  assert.ok(spans.every(([a, b]) => HOTEL_ENTRANCE.x < a || HOTEL_ENTRANCE.x > b));
  assert.ok(Math.abs(spans[1][0] - spans[0][1] - DOOR_OPENING.width) < 1e-9);
});

test('threat tests swept positions rather than end-of-pass hiding', () => {
  const run = createRun(42, 'host');
  run.join('guest');
  advance(run); advance(run); advance(run);
  const s = run.state;
  const delay = s.time;
  run.tick(30, { ready: false });
  assert.equal(s.time, delay);
  run.tick(delay + 7, { ready: true });
  assert.equal(s.phase, 'passing');
  const positions = roomPositions(s.seed);
  const start = threatPosition(s, positions, PASS_TIME);
  const end = threatPosition(s, positions, 0);
  assert.ok(start > end);
  const passed = start - 0.5;
  run.tick(PASS_TIME / 2, { exposed: () => false });
  run.tick(PASS_TIME / 2, { exposed: (state, a, b) => sweptThreatHits(passed, threatPosition(state, positions, a), threatPosition(state, positions, b)) });
  assert.equal(s.phase, 'safe');
  assert.equal(sweptThreatHits((start + end) / 2, start, end), true);
});

test('checkpoint storage persists unlocked locations and seed', async () => {
  const { saveCheckpoint, loadCheckpoints } = await import('../plugins/night-hotel/save.js');
  const data = new Map();
  const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
  assert.deepEqual(loadCheckpoints(storage), {});
  assert.equal(saveCheckpoint(storage, 2, 123), false);
  assert.equal(saveCheckpoint(storage, 11, 123), true);
  assert.equal(saveCheckpoint(storage, 21, 456), true);
  assert.deepEqual(loadCheckpoints(storage), { 11: 123, 21: 456 });
});

test('independent closet occupancy and wide rooms', () => {
  const run = createRun(42, 'host');
  run.join('guest');
  assert.equal(run.act('host', 'hide', 0), true);
  assert.equal(run.act('guest', 'hide', 0), false);
  assert.equal(run.state.party[0][1], closetCode(1, 0));
  assert.equal(run.act('host', 'unhide'), true);
  assert.equal(run.act('guest', 'hide', 0), true);
  assert.equal(roomWidth(planRoom(42, 8).layout), 10.4);
  assert.equal(roomPositions(42)[7].width, 10.4);
  assert.equal(validSnapshot(run.snapshot()), true);
});
test('lockpick can be collected only once and spent at a locked door', () => {
  const seed = Array.from({length:100}, (_,i)=>i).find(s => planRoom(s,11).loot === 'lockpick' && planRoom(s,12).keyPlace);
  const run = createRun(seed, 'host', 11);
  if(planRoom(seed,11).chest)assert.equal(run.act('host','chest'),true);
  if(planRoom(seed,11).lootDrawer>=0)assert.equal(run.act('host','drawer',planRoom(seed,11).lootDrawer),true);
  assert.equal(run.act('host', 'lockpick'), true);
  assert.equal(run.act('host', 'lockpick'), false);
  assert.equal(lockpickCount(run.state), 1);
  assert.equal(lockpickTaken(run.state, 11), true);
  run.act('host','door'); run.tick(0.8);
  if(run.state.phase !== 'safe') { run.act('host','hide'); run.tick(30); run.act('host','unhide'); }
  assert.equal(run.act('host','pick-lock'),true);
  assert.equal(lockpickCount(run.state),0);
  assert.equal(run.state.key,true);
  assert.equal(validSnapshot(run.snapshot()),true);
});

test('corridor locks, separate keys, and open doors persist', () => {
  const run = createRun(42, 'host');
  run.join('guest');
  while (run.state.room < 6) advance(run);
  const plan = planRoom(42, 6);
  assert.equal(plan.layout, 'corridor');
  assert.notEqual(plan.sideLocked, plan.sideKeyRoom);
  assert.equal(run.act('host', 'side-open', plan.sideLocked), false);
  assert.equal(run.act('host', 'side-key'), true);
  assert.equal(sideKeyTaken(run.state, 6), true);
  assert.equal(run.act('guest', 'side-open', plan.sideLocked), true);
  assert.equal(sideUnlocked(run.state, 6), true);
  assert.equal(sideOpen(run.state, 6, plan.sideLocked), true);
  assert.equal(run.act('guest', 'side-close', plan.sideLocked), true);
  assert.equal(sideOpen(run.state, 6, plan.sideLocked), false);
  assert.equal(run.act('host', 'side-open', plan.sideLocked), true);
  assert.equal(validSnapshot(run.snapshot()), true);
});
test('key locations vary across seeded plans', () => {
  const plans = Array.from({length:100}, (_,i) => planRoom(i, 12));
  assert.ok(['drawer','desk','shelf','crate'].every(place => plans.some(p => p.keyPlace === place)));
});

test('large desk cover requires enough clearance and a low pose', () => {
  const b = { minX: -1.06, maxX: 1.06, minZ: -0.74, maxZ: 0.74, clearance: 1.18 };
  const at = { x: 0, y: -0.5, z: 0 };
  assert.equal(underDesk(b, at, 1.6, 1), true);
  assert.equal(underDesk(b, at, 1.6, 0), false);
  assert.equal(underDesk(b, at, 2.0, 1), false);
  assert.equal(underDesk(b, { ...at, x: 1.3 }, 1.6, 1), false);
  assert.equal(underDesk({ ...b, clearance: 0.7 }, at, 1.6, 1), false);
  assert.equal(underDesk(b, { ...at, y: 0 }, 1.6, 0, 1, 0), true);
});

import { CORRIDOR, corridorFixtures, corridorFurniture, closetSlots, closetClearance, footprint, overlaps } from '../rooms/night-hotel/layout.js';
test('expanded guest corridors have lights in every chamber and a clear aisle', () => {
  assert.equal(CORRIDOR.halfAisle*2, 3.8);
  const lights = corridorFixtures();
  assert.equal(lights.length,9);
  assert.equal(lights.filter(l => l.x !== 0).length,6);
  for (const n of [6,16,25]) {
    const plan=planRoom(42,n);
    assert.equal(plan.dark,false);
    const reserved=closetSlots(plan,19.2).map(closetClearance);
    for(let i=0;i<6;i++){
      const side=i%2?-1:1;
      const f=corridorFurniture(i,side,CORRIDOR.depth*(1-Math.floor(i/2)));
      const box=footprint(f.x,f.z,i===2?2.12:1.1,i===2?1.48:0.8);
      assert.ok(reserved.every(b=>!overlaps(b,box,0.12)));
      assert.ok(Math.abs(f.x)>CORRIDOR.halfAisle+1);
    }
  }
});
test('ballrooms always require a key', () => {
  for(let seed=0;seed<100;seed++) for(const n of [8,18,27]) assert.ok(planRoom(seed,n).keyPlace);
});

test('run statistics freeze on completion and fit the network envelope', () => {
 const run=createRun(42,'host');run.join('guest');run.tick(.25,{elapsed:2.5});
 assert.equal(run.snapshot().stats[0],2500);
 for(let n=1;n<=ROOM_COUNT;n++)advance(run);
 const s=run.snapshot();assert.equal(s.phase,'complete');assert.ok(s.stats[1]>0&&s.stats[3]>0);assert.equal(s.stats[5],2);
 run.tick(100);assert.deepEqual(run.snapshot(),s);
 assert.equal(validSnapshot(s),true);
 assert.ok(JSON.stringify({seq:100000,s:{...s,party:Array.from({length:4},(_,i)=>[String(i).repeat(64),false]),stats:[604800000,30,3,30,30,4]}}).length<=896);
});
test('results persist and compare only equal start and mode',async()=>{
 const {createResult,storeResult,loadResults,bestResult,formatDuration}=await import('../plugins/night-hotel/results.js');
 const storage={v:null,getItem(){return this.v},setItem(k,v){this.v=v}};
 const s={phase:'complete',seed:42,start:1,attempt:0,stats:[123456,10,2,5,1,1]};
 const a=createResult(s,'a',1),b=createResult({...s,start:11},'b',2),c=createResult({...s,stats:[1000,10,2,5,1,2]},'c',3);
 assert.equal(a.score,5000+750+600+1377);
 assert.equal(storeResult(storage,a),true);storeResult(storage,a);storeResult(storage,b);storeResult(storage,c);
 assert.equal(loadResults(storage).length,3);assert.equal(bestResult(loadResults(storage),a).id,'a');assert.equal(formatDuration(123456),'02:03.4');
 const coop={...s,stats:[...s.stats.slice(0,5),2]};
 const ai=createResult(coop,'d',4,{ai:true});
 assert.equal(storeResult(storage,ai),true);
 assert.equal(bestResult([c],ai),null);
 assert.equal(bestResult([ai],c),null);
 assert.equal(bestResult(loadResults(storage),ai).id,'d');
});

test('personal inventory stores items in acquisition order with shared keys excluded',()=>{
 const seed=Array.from({length:1000},(_,i)=>i).find(i=>planRoom(i,11).loot==='lockpick');
 const run=createRun(seed,'host',11);run.join('guest');
 if(planRoom(seed,11).chest)assert.equal(run.act('guest','chest'),true);
 if(planRoom(seed,11).lootDrawer>=0)assert.equal(run.act('guest','drawer',planRoom(seed,11).lootDrawer),true);
 assert.equal(run.act('guest','lockpick'),true);
 assert.equal(run.state.party[0][2],'F');assert.equal(run.state.party[1][2],'FP');
 assert.equal(run.act('host','lockpick'),false);
 assert.equal(validSnapshot(run.snapshot()),true);
 assert.equal(validSnapshot({...run.snapshot(),party:[['host',false,'FPPPPP']]}),false);
});

test('chests must be opened before taking their contents and persist',()=>{
 const seed=Array.from({length:1000},(_,i)=>i).find(i=>planRoom(i,11).chest);
 const run=createRun(seed,'host',11);run.join('guest');
 const kind=planRoom(seed,11).loot;
 assert.equal(run.act('host',kind),false);
 assert.equal(run.act('guest','chest'),true);
 assert.equal(chestOpen(run.snapshot(),11),true);
 assert.equal(run.act('host','chest'),false);
 assert.equal(run.act('host',kind),true);
 assert.equal(run.act('guest',kind),false);
 assert.equal(validSnapshot(run.snapshot()),true);
});

test('wardrobe pressure warns and ejects only outside encounters',()=>{
 const run=createRun(42,'host',11);run.act('host','door');run.tick(.8);
 if(run.state.phase!=='safe')run.tick(30,{exposed:()=>false});
 assert.equal(run.state.room,12);
 assert.equal(run.state.phase,'safe');
 assert.equal(run.act('host','hide'),true);
 assert.deepEqual(run.updateClosetPressure(CLOSET_PRESSURE.warning-1),[]);
 assert.deepEqual(run.updateClosetPressure(1),[{id:'host',forced:false}]);
 assert.deepEqual(run.updateClosetPressure(CLOSET_PRESSURE.eject-CLOSET_PRESSURE.warning),[{id:'host',forced:true}]);
 assert.equal(run.state.party[0][1],false);
 assert.equal(run.act('host','hide'),false);
 run.updateClosetPressure(CLOSET_PRESSURE.cooldown-.1);
 assert.equal(run.act('host','hide'),false);
 run.updateClosetPressure(.2);
 assert.equal(run.act('host','hide'),true);
 run.state.phase='warning';
 assert.deepEqual(run.updateClosetPressure(30),[]);
 assert.equal(run.state.party[0][1],closetCode(12,0));
 run.state.phase='safe';
 assert.deepEqual(run.updateClosetPressure(17),[]);
});
test('wardrobe pressure leaves checkpoints and physical furniture hiding alone',()=>{
 const run=createRun(42,'host',11);
 assert.equal(run.act('host','hide'),true);
 assert.deepEqual(run.updateClosetPressure(60),[]);
 assert.equal(run.act('host','unhide'),true);
 run.setBedHidden('host',true);
 assert.deepEqual(run.updateClosetPressure(60),[]);
 assert.equal(run.state.party[0][1],2);
});

test('drawer loot is inaccessible until opened, and cannot share the key drawer',()=>{
 const seed=Array.from({length:1000},(_,i)=>i).find(i=>['lockpick','lighter'].includes(planRoom(i,11).loot)&&planRoom(i,11).lootDrawer>=0);
 const run=createRun(seed,'host',11),plan=planRoom(seed,11);
 assert.notEqual(plan.lootDrawer,plan.keyDrawer);
 assert.equal(lootAccessible(run.snapshot(),plan,11),false);
 assert.equal(run.act('host',plan.loot),false);
 assert.equal(run.act('host','drawer',plan.lootDrawer),true);
 assert.equal(lootAccessible(run.snapshot(),plan,11),true);
 assert.equal(run.act('host',plan.loot),true);
 assert.equal(run.act('host',plan.loot),false);
});
test('electrical panels restore only local dark or damaged rooms outside an encounter',()=>{
 const seed=Array.from({length:2000},(_,i)=>i).find(i=>planRoom(i,12).powerPanel&&planRoom(i,12).dark);
 const run=createRun(seed,'host',11);run.act('host','door');run.tick(.8);
 const plan=planRoom(seed,12);
 if(run.state.phase!=='safe'){
   assert.equal(run.act('host','restore-power'),false);
   run.tick(30,{exposed:()=>false});
 }
 assert.equal(roomUnpowered(run.snapshot(),plan,12),true);
 assert.equal(run.act('host','restore-power',null,11),false);
 assert.equal(run.act('host','restore-power'),true);
 assert.equal(powerRestored(run.snapshot(),12),true);
 assert.equal(roomUnpowered(run.snapshot(),plan,12),false);
 assert.equal(run.act('host','restore-power'),false);
 run.state.broken |= 1<<11;
 assert.equal(run.act('host','restore-power'),true);
 assert.equal(roomUnpowered(run.snapshot(),plan,12),false);
 assert.equal(validSnapshot(run.snapshot()),true);
});
test('wardrobe pressure does not accumulate while an encounter is pending',()=>{
 const run=createRun(42,'host',11);run.act('host','door');run.tick(.8);
 run.state.phase='waiting';run.act('host','hide');
 assert.deepEqual(run.updateClosetPressure(120),[]);
 assert.equal(run.state.party[0][1],closetCode(12,0));
});

import { occludesSegment } from '../rooms/night-hotel/cutaway.js';
test('cutaway detects only walls between camera and avatar',()=>{
 const b={min:{x:-.1,y:0,z:-2},max:{x:.1,y:2.8,z:2}};
 assert.equal(occludesSegment({x:-3,y:1.8,z:0},{x:1,y:1.1,z:0},b),true);
 assert.equal(occludesSegment({x:3,y:1.8,z:0},{x:1,y:1.1,z:0},b),false);
 assert.equal(occludesSegment({x:-3,y:4,z:0},{x:1,y:4,z:0},b),false);
 assert.equal(occludesSegment({x:-3,y:1.8,z:3},{x:1,y:1.1,z:3},b),false);
});

test('hush is a slower encounter where still players can survive without hiding',()=>{
 const plan=planRoom(42,14);
 assert.equal(plan.threat,'hush');
 const s={seed:42,room:14,start:1,pass:0,time:5.2};
 assert.equal(threatDuration(s),5.2);
 const positions=roomPositions(42);
 const from=threatPosition(s,positions,5.2),to=threatPosition(s,positions,0);
 const at={x:40,y:0,z:(from+to)/2};
 assert.equal(threatExposes('hush',{at,hidden:false,still:1},from,to),false);
 assert.equal(threatExposes('hush',{at,hidden:false,still:.2},from,to),true);
 assert.equal(threatExposes('hush',{at,hidden:true,still:0},from,to),false);
 assert.equal(threatExposes('rush',{at,hidden:false,still:2},from,to),true);
 assert.equal(stillness({x:40,y:0,z:0,still:.5},{x:40,y:0,z:0},.2),.7);
 assert.equal(stillness({x:40,y:0,z:0,still:1},{x:40.5,y:0,z:0},.1),0);
});
test('cutaway restores the original visibility after returning to first person',async()=>{
 const {updateCutaway}=await import('../rooms/night-hotel/cutaway.js');
 const part={full:{visible:true},low:{visible:false,scale:{y:1}},bounds:{min:{x:-.1,y:0,z:-2},max:{x:.1,y:2.8,z:2}}};
 const room={group:{visible:true},roof:{visible:true},cutaways:[part]};
 const camera={x:-3,y:1.8,z:0},actor={x:1,y:0,z:0};
 updateCutaway([room],camera,actor,1.6,true);
 assert.equal(part.full.visible,false);assert.equal(part.low.visible,true);
 updateCutaway([room],camera,actor,1.6,false);
 assert.equal(part.full.visible,true);assert.equal(part.low.visible,false);
});

test('slow continuous movement cannot accumulate stillness at high frame rates',()=>{
 let previous={x:0,y:0,z:0,still:0,anchor:{x:0,y:0,z:0}};
 for(let n=1;n<=120;n++){
   const position={x:n*.003,y:0,z:0};
   const still=stillness(previous,position,1/120);
   previous={...position,still,anchor:still>0?previous.anchor:position};
   assert.ok(still<.65);
 }
});

import {hasRoomBit,setRoomBit,chasePosition} from '../plugins/night-hotel/game.js';
test('50-room state preserves bits above 32 and chase advances to new checkpoint',()=>{
 let mask=setRoomBit(0,50);mask=setRoomBit(mask,32);assert.equal(hasRoomBit(mask,50),true);assert.equal(hasRoomBit(mask,32),true);assert.equal(hasRoomBit(setRoomBit(mask,32,false),50),true);
 const run=createRun(42,'host',21);run.join('guest');
 while(run.state.room<30)advance(run);
 assert.equal(run.state.phase,'chase-intro');run.tick(3,{chaseReady:true});assert.equal(run.state.phase,'chase');
 for(let n=30;n<=34;n++){assert.equal(run.state.room,n);run.tick(1,{chaseExit:true});}
 assert.equal(run.state.room,35);assert.equal(run.state.phase,'safe');assert.equal(checkpoint(39),35);
 assert.equal(validSnapshot(run.snapshot()),true);
});
test('chase fails if pursuer catches a player and cannot be skipped with the door action',()=>{
 const run=createRun(42,'host',21);run.join('guest');while(run.state.room<30)advance(run);
 run.tick(3,{chaseReady:true});assert.equal(run.act('host','door'),false);
 const pos=roomPositions(42);assert.ok(chasePosition(pos,2)<chasePosition(pos,1));
 run.tick(1,{chaseCaught:()=>true});assert.equal(run.state.phase,'failed');
});

test('legacy 30-room records remain valid but do not compete with 50-room results',async()=>{
 const {createResult,validResult,scoreResult,bestResult}=await import('../plugins/night-hotel/results.js');
 const stats=[123456,10,2,5,1,1];
 const old={id:'old',date:1,seed:42,start:1,attempt:0,stats,score:scoreResult(1,stats,30)};
 const current=createResult({phase:'complete',seed:42,start:1,attempt:0,stats},'new',2);
 assert.equal(validResult(old),true);assert.equal(current.end,50);assert.equal(bestResult([old,current],old).id,'old');
});

import {chaseLayout,chaseLanes,chaseLowPass,lowPassOverlap} from '../rooms/night-hotel/chase-layout.js';
test('chase layouts have varied, unobstructed side lanes',()=>{
 const layouts=Array.from({length:5},(_,i)=>chaseLayout(30+i));
 assert.equal(new Set(layouts.map(JSON.stringify)).size,5);
 for(const layout of layouts)for(const o of layout){
  assert.ok(o.z-o.d/2>-5&&o.z+o.d/2<5);
  for(const lane of chaseLanes(o)){
   assert.ok(Math.abs(lane)+.35<3.2);
   assert.ok(Math.abs(lane-o.x)>o.w/2+.35);
  }
 }
});
test('chase intro stays armed once all players arrive',()=>{
 const run=createRun(42,'host',21);run.join('guest');while(run.state.room<30)advance(run);
 run.tick(1,{chaseReady:true});assert.equal(run.state.phase,'chase-intro');
 run.tick(2,{chaseReady:false});assert.equal(run.state.phase,'chase');
});

test('final exit requires three distinct shared circuits after echo',()=>{
 const run=createRun(42,'host',41);run.join('guest');
 while(run.state.room<ROOM_COUNT)advance(run);
 assert.equal(run.act('host','circuit',0),false);
 run.act('host','hide',0);run.act('guest','hide',1);run.tick(40);
 run.act('host','unhide');run.act('guest','unhide');
 assert.equal(run.state.phase,'safe');assert.equal(finaleReady(run.state),false);
 assert.equal(run.act('host','door'),false);assert.equal(run.act('host','pick-lock'),false);
 assert.equal(run.act('host','circuit',3),false);
 assert.equal(run.act('guest','circuit',0),true);
 assert.equal(circuitOn(run.snapshot(),0),true);assert.equal(run.act('host','circuit',0),false);
 assert.equal(run.act('host','circuit',1),true);assert.equal(finaleCount(run.state),2);
 assert.equal(run.act('host','door'),false);assert.equal(run.act('guest','circuit',2),true);
 assert.equal(finaleReady(run.state),true);assert.equal(validSnapshot(run.snapshot()),true);
 assert.equal(run.act('host','door'),true);run.tick(.8);assert.equal(run.state.phase,'complete');
});
test('chase checkpoint allows the whole party to restart before the intro',()=>{
 const run=createRun(42,'host',checkpoint(33),1);assert.equal(run.state.room,30);assert.equal(run.join('guest'),true);
 run.tick(.5,{chaseReady:true});assert.equal(run.join('late'),false);
 assert.equal(validSnapshot(run.snapshot()),true);
});

test('bundled visual assets have provenance and valid file signatures',async()=>{
 const {readFileSync}=await import('node:fs');const root='sample/rooms/night-hotel/';
 const rows=['models','textures-icons','interiors'].flatMap(name=>JSON.parse(readFileSync(root+'art/'+name+'.json','utf8')));
 for(const row of rows){const bytes=readFileSync(root+row.to);assert.match(row.sha,/^[0-9a-f]{40}$/);assert.ok(['CC0','CC-BY-3.0'].includes(row.license));if(row.to.endsWith('.glb'))assert.equal(bytes.toString('ascii',0,4),'glTF');if(row.to.endsWith('.png'))assert.equal(bytes.toString('ascii',1,4),'PNG');if(row.to.endsWith('.svg'))assert.match(bytes.toString(),/<svg/);if(row.to.endsWith('.jpg'))assert.equal(bytes.readUInt16BE(0),0xffd8);}
});

test('rare branches connect to the adjacent entrance and retain deterministic layout',()=>{
 let normal=0,total=0;
 for(let seed=0;seed<100;seed++){
  const positions=roomPositions(seed);assert.deepEqual(positions,roomPositions(seed));
  for(let i=0;i<positions.length;i++){
   const r=positions[i];assert.equal(r.entryX,0);
   assert.ok(Math.abs(r.exitX)+.74<r.width/2);
   if(r.decoyX!==null){
    if(r.chaseTurn&&r.bend){assert.equal(r.decoyX,0);assert.equal(i+1,chaseTurnRoom(seed));}
    else if(r.junction){assert.equal(r.decoyX,0);assert.ok(r.bend);}
    else {assert.equal(r.decoyX,-r.exitX);assert.ok(Math.abs(r.exitX-r.decoyX)>1.48);}
   }
   if(i+1<30||i+1>34){total++;if(r.decoyX!==null)normal++;}
  }
  assert.notEqual(positions[chaseTurnRoom(seed)-1].decoyX,null);assert.equal(positions.slice(29,34).filter(r=>r.decoyX!==null).length,1);
 }
 assert.ok(normal>0&&normal/total<.12);
});

test('chase low barriers are limited to two rooms, separated from solid obstacles',()=>{
 assert.deepEqual([30,31,32,33,34].filter(n=>chaseLowPass(n)),[31,33]);
 for(const n of [31,33]){const b=chaseLowPass(n);for(const o of chaseLayout(n))assert.ok(Math.abs(b.z-o.z)>(b.depth+o.d)/2);}
});

import {closetPeekPose,CLOSET_PEEK,CLOSET_LOUVERS,closetCameraMode,outsideClosetCamera} from '../rooms/night-hotel/closet-view.js';
test('closet view stays within the cabinet and faces the louvers on both sides',()=>{
 for(const yaw of [-Math.PI/2,Math.PI/2]){
  const closet={position:{x:40,z:-12},yaw};
  for(const heading of [yaw,yaw+2,yaw-2]){
   const p=closetPeekPose(closet,heading,1.2);
   assert.ok(Math.abs(p.x-40)<=.26&&Math.abs(p.z+12)<=.26);
   assert.equal(p.y,CLOSET_PEEK.y);assert.equal(p.pitch,CLOSET_PEEK.pitch);
   const forward=p.dx*Math.sin(yaw)+p.dz*Math.cos(yaw);
   assert.ok(forward>.9);
   for(const face of [.41,.51]){
    const at=p.y+p.dy*(face-CLOSET_PEEK.forward)/forward;
    for(let i=0;i<CLOSET_LOUVERS.count;i++)assert.ok(Math.abs(at-(CLOSET_LOUVERS.first+i*CLOSET_LOUVERS.step))>CLOSET_LOUVERS.thickness/2);
   }
  }
 }
});

import {assistProgress} from '../plugins/night-hotel/api/index.js';
import {chaseCrouchHint} from '../plugins/night-hotel/guidance.js';
test('only a completed explicit exit with standing clearance restores posture',()=>{
 const options={manual:false,valid:true,expired:false,distance:.02,tolerance:.1,exit:true,clear:true};
 assert.equal(assistProgress(options),'stand');
 for(const patch of [{manual:true},{expired:true},{valid:false}])assert.equal(assistProgress({...options,...patch}),'cancel');
 assert.equal(assistProgress({...options,exit:false}),'finish');
 assert.equal(assistProgress({...options,clear:false}),'finish');
 assert.equal(assistProgress({...options,distance:1}),'move');
});
test('chase hint follows assigned key or touch mode',()=>{
 const translate=(id,{key})=>id+':'+key;
 assert.equal(chaseCrouchHint(translate,{touch:false,key:'Ctrl'}),'hotel.chaseCrouchKey:Ctrl');
 assert.equal(chaseCrouchHint(translate,{touch:true,key:'C'}),'hotel.chaseCrouchTouch:C');
});

test('low barrier auto crouch starts only after entering the collision footprint',()=>{
 const box={minX:-3,maxX:3,minZ:-.2,maxZ:.2};
 assert.equal(lowPassOverlap(box,{x:0,z:.45}),false);
 assert.equal(lowPassOverlap(box,{x:0,z:.44}),true);
 assert.equal(lowPassOverlap(box,{x:0,z:-.44}),true);
 assert.equal(lowPassOverlap(box,{x:0,z:-.46}),false);
});

test('turn rooms reserve the entry and align the lateral corridor with the next entrance',()=>{
 for(let seed=0;seed<100;seed++){
  const positions=roomPositions(seed);
  for(const n of positions.flatMap((p,i)=>p.turn?[i+1]:[])){const p=positions[n-1];assert.equal(planRoom(seed,n).layout,'turn');assert.equal(p.entryX,0);assert.equal(p.exitX,p.mirror*1.95);assert.equal(positions[n].entryX,0);assert.equal(p.decoyX,p.junction?0:null);}
 }
});

test('closet view follows the selected camera mode even when changed while hidden',()=>{
 for(const mode of [1,2,3])assert.equal(closetCameraMode(false,mode),null);
 assert.equal(closetCameraMode(true,3),'orbit');assert.equal(closetCameraMode(true,1),'peek');assert.equal(closetCameraMode(true,2),'orbit');
});
test('orbit camera remains outside the opaque cabinet at close zoom',()=>{
 for(let q=0;q<4;q++){
  const closet={position:{x:40,z:-12},yaw:q*Math.PI/2};
  for(const at of [{x:40,y:1.5,z:-12},{x:40.1,y:2.2,z:-12.1},{x:40,y:3,z:-12},{x:42,y:1.6,z:-12}]){
   const p=outsideClosetCamera(closet,at),dx=p.x-40,dz=p.z+12;
   assert.ok(p.y>=2.43||Math.abs(dx*Math.sin(closet.yaw)+dz*Math.cos(closet.yaw))>=.64-1e-8||Math.abs(dx*Math.cos(closet.yaw)-dz*Math.sin(closet.yaw))>=.79-1e-8);
   assert.equal(p.y,at.y);
  }
 }
});

import {passageIsOpen,checkpointDoorClosed,walkableRooms} from '../plugins/night-hotel/game.js';
test('checkpoint rear door can be reopened from either side without repeating progression',()=>{
 for(const from of [20,21]){
  const run=createRun(42,'host',21,1);run.join('guest');
  assert.deepEqual(walkableRooms(run.state),{first:17,last:21});
  assert.equal(doorIsOpen(run.state,20),true);assert.equal(passageIsOpen(run.state,20),false);
  assert.equal(passageIsOpen(run.state,19),true);assert.equal(checkpointDoorClosed(run.state),true);
  assert.equal(run.act('guest','reopen',null,19),false);
  assert.equal(run.act('guest','reopen',null,from),true);
  assert.equal(run.act('host','reopen',null,21),false);
  assert.equal(passageIsOpen(run.state,20),true);assert.equal(run.state.room,21);
  assert.equal(run.state.history.length,20);assert.equal(validSnapshot(run.snapshot()),true);
  assert.equal(run.act('host','hide',0,20),true);assert.equal(validSnapshot(run.snapshot()),true);
  assert.equal(run.act('host','unhide'),true);
  assert.equal(run.act('host','drawer',0,20),false);
 }
});

test('a closed door pulls the camera in front of it and stays visible',async()=>{
 const {createDoorCamera,updateCutaway}=await import('../rooms/night-hotel/cutaway.js');
 const door={frame:{visible:true},pivot:{rotation:{y:0}}},full={visible:true};
 const bounds={min:{x:-.82,y:0,z:1.8},max:{x:.82,y:2.45,z:2.2}};
 const rooms=[{group:{visible:true},roof:null,cutaways:[{full,low:null,bounds,door}]}];
 const actor={x:0,y:0,z:0},head={x:0,y:1.4,z:0},camera={x:0,y:1.4,z:3.4};
 const follow=createDoorCamera(),at=(z)=>({x:0,y:1.4,z});
 // As the door swings shut the camera moves in without a jump and ends in front of it.
 let last=3.4;door.pivot.rotation.y=Math.PI/2;
 for(let i=0;i<120;i++){
  door.pivot.rotation.y*=Math.exp(-6/60);Object.assign(camera,at(3.4));follow.update(rooms,camera,head,1/60);
  assert.ok(Math.abs(camera.z-last)<.25,`step ${i}: ${last} -> ${camera.z}`);last=camera.z;
 }
 assert.ok(camera.z<1.8&&camera.z>1.4);
 updateCutaway(rooms,camera,actor,1.6,true);assert.equal(full.visible,true);
 // With no room in front of the door the camera keeps its distance and the door opens the view.
 const close=at(4.6);for(let i=0;i<120;i++){Object.assign(close,at(4.6));follow.update(rooms,close,at(1.4),1/60);}
 assert.ok(close.z>2.1);
 updateCutaway(rooms,close,at(1.4),1.6,true);assert.equal(full.visible,false);
 // An open door neither pulls the camera nor disappears.
 door.pivot.rotation.y=Math.PI/2;for(let i=0;i<240;i++){Object.assign(close,at(4.6));follow.update(rooms,close,at(1.4),1/60);}
 assert.equal(close.z,4.6);
 updateCutaway(rooms,close,at(1.4),1.6,true);assert.equal(full.visible,true);
});

test('failed results retain progress, never count the failed room as cleared or compete with clears',async()=>{
 const {createResult,validResult,clearedRooms,bestResult,resultOutcome,storeResult,loadResults,resultReady}=await import('../plugins/night-hotel/results.js');
 const s={phase:'failed',seed:42,start:21,room:23,attempt:1,stats:[12000,2,0,1,0,1]};
 const failure=createResult(s,'failure',2),clear=createResult({...s,phase:'complete'},'clear',1);
 assert.equal(validResult(failure),true);assert.equal(resultOutcome(failure),'failed');assert.equal(clearedRooms(failure),2);
 assert.equal(clearedRooms(createResult({...s,room:21},'first',3)),0);
 assert.equal(bestResult([failure,clear],failure),null);assert.equal(bestResult([failure,clear],clear).id,'clear');
 const storage={v:null,getItem(){return this.v},setItem(k,v){this.v=v}};
 assert.ok(storeResult(storage,failure));assert.ok(storeResult(storage,failure));assert.equal(loadResults(storage).length,1);
 assert.equal(createResult({...s,phase:'safe'},'active',3),null);
 assert.equal(resultReady('failed',.8),false);assert.equal(resultReady('failed',3.39),false);assert.equal(resultReady('failed',3.4),true);assert.equal(resultReady('failed',1.8,true),true);
 assert.equal(resultReady('safe',100),false);assert.equal(resultReady('complete',0),true);
});

test('failure metadata identifies the room of contact independently of frontier and freezes progress',async()=>{
 const {createResult,validResult}=await import('../plugins/night-hotel/results.js');
 const run=createRun(42,'host',30);run.tick(3,{chaseReady:true});assert.equal(run.state.phase,'chase');
 run.tick(.2,{chaseCaught:()=>({room:29})});assert.equal(run.state.phase,'failed');
 assert.deepEqual(run.state.failure,[29,'chase']);const snap=run.snapshot();assert.ok(validSnapshot(snap));
 const result=createResult(snap,'caught',1);assert.ok(validResult(result));assert.equal(result.end,30);assert.deepEqual(result.failure,[29,'chase']);
 run.tick(20);assert.deepEqual(run.snapshot(),snap);assert.equal(run.setBedHidden('host',true),false);
 assert.equal(validSnapshot({...snap,failure:[51,'chase']}),false);
 assert.equal(validResult({...result,failure:[29,'unknown']}),true);
  assert.equal(validResult({...result,failure:[29,{}]}),false);
 const timed=createRun(42,'host',30);timed.tick(3,{chaseReady:true});timed.tick(90);assert.deepEqual(timed.state.failure,[30,'timeout']);
});

test('failure transition separates attack, blackout, pause, title and result',async()=>{
 const {failureFrame}=await import('../plugins/night-hotel/api/index.js');
 assert.equal(failureFrame(.5).stage,'attack');assert.equal(failureFrame(.5).darkness,0);
 assert.equal(failureFrame(1.2).stage,'fade');assert.ok(failureFrame(1.2).darkness>0&&failureFrame(1.2).darkness<1);
 assert.equal(failureFrame(1.8).stage,'hold');assert.equal(failureFrame(1.8).darkness,1);assert.equal(failureFrame(1.8).attack,false);
 assert.equal(failureFrame(2.6).title,1);assert.equal(failureFrame(3.39).ready,false);
 assert.equal(failureFrame(3.4).ready,true);assert.equal(failureFrame(3.4).title,0);
 assert.equal(failureFrame(.4,true).darkness,1);assert.equal(failureFrame(.4,true).attack,false);assert.equal(failureFrame(1.8,true).ready,true);
});

test('chase catches individual players, revives them at 035 and fails only when none remain',()=>{
 const run=createRun(42,'host',30);run.join('guest');run.tick(3,{chaseReady:true});
 run.tick(.2,{chaseCaught:()=>[{id:'guest',room:30}]});
 assert.equal(run.state.phase,'chase');
 assert.ok(isEliminated(run.state,'guest'));
 assert.equal(livingMembers(run.state).length,1);
 for(let i=30;i<=34;i++)run.tick(1,{chaseExit:true});
 assert.equal(run.state.room,35);
 assert.equal(livingMembers(run.state).length,2);
 const lost=createRun(42,'host',30);lost.join('guest');lost.tick(3,{chaseReady:true});
 lost.tick(.2,{chaseCaught:()=>[{id:'host',room:30},{id:'guest',room:30}]});
 assert.equal(lost.state.phase,'failed');
 assert.ok(validSnapshot(lost.snapshot()));
});

test('service-room lever replaces key search and synchronizes without expanding the snapshot',()=>{
 for(const difficulty of ['classic','hard']){
  const run=createRun(42,'host',1,0,difficulty);run.join('guest');
  while(run.state.room<7)advance(run);
  const keysBefore=run.state.stats[1];
  const plan=planRoom(42,7);
  assert.equal(plan.lever,true);assert.equal(plan.keyPlace,null);
  run.tick(40,{exposed:()=>[]});
  assert.equal(objectiveReady(run.state),false);
  assert.equal(run.act('host','door'),false);
  assert.equal(run.act('guest','circuit',1),false);
  assert.equal(run.act('guest','circuit',0),true);
  assert.equal(run.act('host','circuit',0),false);
  assert.equal(circuitOn(run.state,0,7),true);
  assert.equal(circuitOn(run.state,0),false);
  assert.equal(run.state.d.length,ROOM_COUNT*2);
  assert.equal(run.state.stats[1],keysBefore);
  assert.ok(validSnapshot({...run.snapshot(),start:1})); // The run starts at room 7 only to reach the lever; real runs start at checkpoints.
  assert.ok(run.act('host','door'));run.tick(.8);
  assert.equal(run.state.room,8);
  assert.ok(circuitOn(run.state,0,7));
 }
});

test('result history keeps historical rules and discards malformed stored records',async()=>{
 const {createResult,validResult,storeResult,loadResults}=await import('../plugins/night-hotel/results.js');
 const stats=[1000,60,12,70,60,1];
 const run=createRun(42,'host');
 assert.ok(validSnapshot({...run.snapshot(),stats}));
 const result=createResult({phase:'failed',difficulty:'hard',seed:42,start:25,room:27,attempt:2,stats},'new',2);
 assert.equal(result.stats[2],12);
 const historical={...result,id:'old',difficulty:'retired-mode',start:17,end:55,score:123};
 assert.ok(validResult(historical));
 const storage={v:JSON.stringify([historical,{...result,id:'broken',stats:null}]),getItem(){return this.v},setItem(k,v){this.v=v}};
 assert.ok(storeResult(storage,result));
 assert.deepEqual(loadResults(storage).map(r=>r.id),['new','old']);
 assert.equal(loadResults(storage)[1].score,123);
});
