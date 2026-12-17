import test from 'node:test';import assert from 'node:assert/strict';
import {furnishRoom,footprint,overlaps,closetSlots,closetClearance,dresserPlacement} from '../sample/plugins/night-hotel/layout.js';
import {planRoom,roomPositions} from '../sample/plugins/night-hotel/game.js';
import {ambientAnchor,ambientLight} from '../sample/plugins/night-hotel/sound.js';
test('optional furnishing avoids reserved paths and mandatory furniture',()=>{
 let added=0;
 for(let seed=0;seed<20;seed++)for(const [i,p] of roomPositions(seed).entries()){
  const plan=planRoom(seed,i+1),dresser=dresserPlacement(plan,p.depth,p.width,p.bend);
  const blocked=[...closetSlots(plan,p.depth).map(closetClearance),footprint(dresser.x-.7,dresser.z,2,1.6)];
  const opts={plan,width:p.width,depth:p.depth,bend:p.bend,exitX:p.exitX,blocked,number:i+1};
  const furniture=furnishRoom(opts);assert.deepEqual(furniture,furnishRoom(opts));added+=furniture.length;
  for(const f of furniture){
   assert.ok(Math.abs(f.x)+f.w/2<p.width/2&&Math.abs(f.z)+f.d/2<p.depth/2);
   assert.ok(!blocked.some(b=>overlaps(b,f.bounds,.20)));
   assert.ok(!overlaps(f.bounds,footprint(0,0,1.6,p.depth)));
   assert.ok(!overlaps(f.bounds,footprint(p.exitX,-p.depth/2+1,2,2)));
  }
  if(['chase','corridor','ballroom','finale','maze'].includes(plan.layout))assert.equal(furniture.length,0);
 }
 assert.ok(added>100);
});
test('ambient anchors are connected ports and lighting remains positive',()=>{
 const rooms=[{number:1,exit:{x:4,z:2}},{number:2,entrance:{x:4,z:2},exit:{x:8,z:2}},{number:3,entrance:{x:8,z:2}}];
 assert.equal(ambientAnchor(rooms,rooms[1],()=>0),rooms[0].exit);
 assert.equal(ambientAnchor(rooms,rooms[1],()=>.9),rooms[2].entrance);
 assert.equal(ambientAnchor([rooms[1]],rooms[1]),rooms[1].entrance);
 assert.ok(ambientLight('reception',1)>ambientLight('library',1));
 for(const layout of ['storage','maze','chase','turn','finale'])assert.ok(ambientLight(layout,0)>5);
});
