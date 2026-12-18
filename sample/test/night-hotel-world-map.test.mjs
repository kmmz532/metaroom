import {test} from 'node:test';import assert from 'node:assert/strict';
import { isJunctionRoom, roomPositions, chaseTurnRoom } from '../rooms/night-hotel/room-plan.js';
import {localToWorld,worldToLocal,entryLocal,exitLocal,roomBounds,routeAt,progressZ,perimeter,contains} from '../rooms/night-hotel/world-map.js';
test('seeded spatial chains join exactly without intersecting room interiors',()=>{
 let bends=0,min=3;
 for(let seed=0;seed<100;seed++){
  const p=roomPositions(seed);assert.deepEqual(p,roomPositions(seed));
  const n=p.filter(r=>r.bend).length;min=Math.min(min,n);bends+=n;
  for(let i=0;i<p.length;i++){
   const a=p[i],b=roomBounds(a);
   if(i){const prev=p[i-1],exit=localToWorld(prev,exitLocal(prev)),entry=localToWorld(a,entryLocal(a));assert.ok(Math.hypot(exit.x-entry.x,exit.z-entry.z)<1e-6);}
   for(const prev of p.slice(0,i)){const c=roomBounds(prev);assert.ok(b.maxX<=c.minX+1e-6||b.minX>=c.maxX-1e-6||b.maxZ<=c.minZ+1e-6||b.minZ>=c.maxZ-1e-6);}
   const local={x:.7,z:-.5},round=worldToLocal(a,localToWorld(a,local));assert.ok(Math.hypot(round.x-local.x,round.z-local.z)<1e-6);
   for(const f of [0,.25,.5,.75,1]){const z=a.centre+a.depth/2-f*a.depth;assert.ok(Math.abs(progressZ(a,localToWorld(a,routeAt(a,z)))-z)<1e-6);}
   for(const open of [false,true]){
    const boxes=perimeter(a,{rearOpen:open,exitOpen:open});
    assert.equal(boxes.some(b=>contains(b,localToWorld(a,exitLocal(a)))),!open);
    assert.equal(boxes.some(b=>contains(b,localToWorld(a,entryLocal(a)))),!open);
   }
  }
 }
 assert.ok(min>=1&&bends>=200,'prefer multiple real bends');
});

test('spatial threat coordinates remain within the selected room at either end of its progress range',()=>{
 for(const p of roomPositions(42))for(const z of [p.centre-100,p.centre+100])assert.ok(contains(roomBounds(p),localToWorld(p,routeAt(p,z)),1e-6));
});

test('corridor entrances do not coincide with the side-room partitions after bends',()=>{
 for(let seed=0;seed<100;seed++){
  const positions=roomPositions(seed);
  for(const n of [6,16,25,38,46]){
   const r=positions[n-1],prev=positions[n-2];
   assert.equal(r.entryX,0);
   assert.ok(Math.abs(r.entryX)+.74<1.9-.07);
   const a=localToWorld(prev,exitLocal(prev)),b=localToWorld(r,entryLocal(r));
   assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<1e-6);
  }
 }
});

test('all generated hotel rooms fit the extended multiplayer codec',async()=>{
 const {encodeState,decodeState}=await import('../../src/multiplayer/state-codec.js');
 for(let seed=0;seed<100;seed++)for(const p of roomPositions(seed)){
  for(const at of [p.world,localToWorld(p,entryLocal(p)),localToWorld(p,exitLocal(p))]){
   const frame=encodeState({seq:0,p:[at.x,0,at.z,0]});assert.ok(frame);const [x,,z]=decodeState(frame).p;
   assert.ok(Math.abs(x-at.x)<=.00051&&Math.abs(z-at.z)<=.00051);
  }
 }
});

import { turnRooms, planRoom } from '../rooms/night-hotel/room-plan.js';
import {dresserPlacement,footprint,overlaps,numberedDoorClearances,furnishRoom,serviceLeverPlacement,closetSlots,closetClearance,guestAccessoryPlacement,corridorFurniture,CORRIDOR} from '../rooms/night-hotel/layout.js';
test('seeded turn rooms vary by run while keeping introductory rooms and special room layouts intact',()=>{
 const variants=new Set();
 for(let seed=0;seed<100;seed++){
  const turns=turnRooms(seed);variants.add(turns.join(','));assert.equal(turns.length,5);
  const rooms=roomPositions(seed);assert.deepEqual(rooms.flatMap((p,i)=>p.turn?[i+1]:[]),turns);
  assert.ok(rooms.slice(0,8).every(p=>p.quarter===0&&!p.bend));
  assert.ok(rooms.filter(p=>p.bend).length>=1);
  for(const n of turns){const p=rooms[n-1],plan=planRoom(seed,n);if(!p.bend)continue;
   const dresser=dresserPlacement(plan,p.depth,p.width,p.bend);
   const bounds=footprint(dresser.x,dresser.z,1,1.23);
   assert.ok(!overlaps(bounds,footprint(0,1.5,1.3,6)));
   assert.ok(!overlaps(bounds,footprint(p.width/2-.6,-1.35,1.6,2.3)));
  }
 }
 assert.ok(variants.size>30);
});

test('chase selects a seeded side-exit room and keeps both possible directions across seeds',()=>{
 const directions=new Set(),numbers=new Set();
 for(let seed=0;seed<100;seed++){
  const n=chaseTurnRoom(seed),rooms=roomPositions(seed),p=rooms[n-1],next=rooms[n];
  numbers.add(n);
  assert.deepEqual(rooms.slice(29,34).flatMap((r,i)=>r.bend?[i+30]:[]),[n]);
  assert.ok(p.bend);directions.add(p.bend);
  assert.equal(next.quarter,p.quarter-p.bend);assert.equal(p.decoyX,0);
  assert.equal(exitLocal(p).x,p.bend*p.width/2);
  const a=localToWorld(p,exitLocal(p)),b=localToWorld(next,entryLocal(next));assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<1e-6);
 }
 assert.equal(directions.size,2);
 assert.deepEqual([...numbers].sort((a,b)=>a-b),[30,32,34]);
});

test('rare junctions occur only in real turn rooms and stay uncommon',()=>{
 let total=0,turns=0,junctions=0;
 for(let seed=0;seed<100;seed++)for(const p of roomPositions(seed)){
  total++;if(p.bend)turns++;
  if(p.junction){junctions++;assert.ok(p.turn&&p.bend);assert.equal(p.decoyX,0);}
 }
 assert.ok(turns>300);
 assert.ok(junctions>0&&junctions/total<.04);
});

test('optional furnishings respect the approaches to all numbered doors',()=>{
 let junctions=0;
 for(let seed=0;seed<100;seed++)for(const [index,p] of roomPositions(seed).entries()){
  if(!p.junction)continue;
  junctions++;
  const plan={...planRoom(seed,index+1),mirror:p.renderMirror};
  const blocked=numberedDoorClearances(p,plan.mirror);
  assert.equal(blocked.length,3);
  for(const prop of furnishRoom({plan,width:p.width,depth:p.depth,bend:p.bend,exitX:p.exitX*plan.mirror,blocked,number:index+1})){
   assert.ok(!blocked.some(b=>overlaps(b,prop.bounds,.19)));
  }
 }
 assert.ok(junctions>0);
});

test('release lever approaches are clear of the exit and mandatory storage furniture',()=>{
 for(let seed=0;seed<100;seed++){
  const plan=planRoom(seed,7),room=roomPositions(seed)[6],lever=serviceLeverPlacement(room.depth);
  assert.ok(plan.lever);
  const target=footprint(lever.x,lever.targetZ,.5,.5);
  const blocked=[...numberedDoorClearances(room),...closetSlots(plan,room.depth).map(closetClearance)];
  for(let i=0;i<3;i++)blocked.push(footprint(-2.68,-2.9+i*.75,.8,.66));
  assert.ok(blocked.every(b=>!overlaps(b,target)));
 }
});

test('guest accessories vary deterministically without obstructing access',()=>{
 const types=new Set(),locations=new Set();
 for(let seed=0;seed<100;seed++)for(const n of [6,16,25,38,46]){
  const plan=planRoom(seed,n),blocked=closetSlots(plan,CORRIDOR.depth*3).map(closetClearance);
  for(let index=0;index<6;index++){
   const side=index%2?-1:1,z=CORRIDOR.depth*(1-Math.floor(index/2));
   const furniture=corridorFurniture(index,side,z);
   const reserve=[...blocked,footprint(furniture.x,furniture.z,1.1,.8)];
   const a=guestAccessoryPlacement(plan.decorSeed,index,side,z,reserve);
   assert.deepEqual(a,guestAccessoryPlacement(plan.decorSeed,index,side,z,reserve));
   if(index===2){assert.equal(a,null);continue;}
   assert.ok(a);
   types.add(a.type);locations.add(a.x+','+(a.z-z).toFixed(2));
   assert.ok(!reserve.some(b=>overlaps(b,a.bounds,.21)));
   assert.ok(!overlaps(a.bounds,footprint(side*2.85,z,1.8,1.6),.21));
   assert.ok(!overlaps(a.bounds,footprint(side*4.65,z-.80,2.6,1.3),.21));
   assert.ok(a.bounds.minZ>z-CORRIDOR.depth/2&&a.bounds.maxZ<z+CORRIDOR.depth/2);
  }
 }
 assert.equal(types.size,3);
 assert.ok(locations.size>=4);
 assert.equal(guestAccessoryPlacement(42,0,1,0,[footprint(4,1.8,4,3)]),null);
});

test('the per-frame junction lookup agrees with the placed chain, also after the seed changes', () => {
  for (const seed of [1, 42, 1]) roomPositions(seed).forEach((p, i) => assert.equal(isJunctionRoom(seed, i + 1), Boolean(p.junction), `${seed}/${i + 1}`));
});
