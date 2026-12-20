import {test} from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';
import {createChaseCreature} from '../rooms/night-hotel/chase-creature.js';
import {chaseVisualRoute,chaseLayout,chaseLowPass,chaseIntroProgress} from '../rooms/night-hotel/chase-layout.js';
import {exitLocal,entryLocal,localToWorld,atExitApproach} from '../rooms/night-hotel/world-map.js';
import { chasePosition } from '../plugins/night-hotel/game.js';
import { roomPositions } from '../rooms/night-hotel/room-plan.js';
test('articulated creature lowers its silhouette for an underpass',()=>{
 const creature=createChaseCreature(),bounds=new THREE.Box3();let count=0;creature.traverse(n=>{if(n.isMesh)count++;});
 assert.ok(count>30);creature.userData.animate(.2);const tall=bounds.setFromObject(creature).max.y;
 creature.userData.animate(.2,{crouch:1});const low=bounds.setFromObject(creature).max.y;
 assert.ok(low<tall*.75);assert.ok(Number.isFinite(low));
});
test('visual path meets shared thresholds and clear lanes',()=>{
 for(let seed=0;seed<10;seed++)for(let n=30;n<=34;n++){
  const p=roomPositions(seed)[n-1];
  for(const [progress,port] of [[p.centre+p.depth/2,entryLocal(p)],[p.centre-p.depth/2,exitLocal(p)]]){
   const route=chaseVisualRoute(p,n,progress);assert.ok(Math.hypot(route.x-port.x,route.z-port.z)<1e-7);
  }
  if(p.bend){
   const mirror=p.renderMirror;
   for(let i=0;i<=200;i++){
    const r=chaseVisualRoute(p,n,p.centre+p.depth/2-i*p.depth/200);
    for(const o of chaseLayout(n,30,p.bend))assert.ok(Math.abs(r.x-o.x*mirror)>=o.w/2+.25||Math.abs(r.z-o.z)>=o.d/2+.25);
   }
   assert.equal(atExitApproach(p,localToWorld(p,{x:0,z:-p.depth/2+.5})),false);
   assert.equal(atExitApproach(p,localToWorld(p,{x:p.bend*(p.width/2-.5),z:exitLocal(p).z})),true);
  }else for(const o of chaseLayout(n)){const x=chaseVisualRoute(p,n,p.centre+o.z).x;assert.ok(Math.abs(x-o.x*p.mirror)>o.w/2);}
  const low=chaseLowPass(n);if(low)assert.equal(chaseVisualRoute(p,n,p.centre+low.z).crouch,1);
 }
});

test('chase intro and running phase share a starting coordinate, including a rotated approach room',()=>{
 for(let seed=0;seed<100;seed++){
  const rooms=roomPositions(seed),z=chaseIntroProgress(rooms);
  assert.equal(z,chasePosition(rooms,0));
  const index=rooms.findIndex(p=>z>=p.centre-p.depth/2&&z<=p.centre+p.depth/2);
  assert.ok(index>=0&&index<29);
  const room=rooms[index];
  const a=chaseVisualRoute(room,index+1,z),b=chaseVisualRoute(room,index+1,chasePosition(rooms,0));
  assert.deepEqual(a,b);
  const exit=exitLocal(room),end=chaseVisualRoute(room,index+1,room.centre-room.depth/2);
  assert.ok(Math.hypot(end.x-exit.x,end.z-exit.z)<1e-6);
 }
});

test('ryokan pursuer unfolds without walking in place, then resumes the shared gait',()=>{
 const creature=createChaseCreature({noh:true}),bounds=new THREE.Box3();
 creature.userData.animate(.1,{intro:0,warning:true});
 const low=bounds.setFromObject(creature).max.y;
 creature.userData.animate(2,{intro:0,warning:true});
 assert.equal(bounds.setFromObject(creature).max.y,low);
 creature.userData.animate(2,{intro:1,warning:true});
 const tall=bounds.setFromObject(creature).max.y;
 assert.ok(tall>low+.1);
 creature.userData.animate(0,{intro:1});
 assert.ok(Math.abs(bounds.setFromObject(creature).max.y-tall)<1e-6);
 creature.userData.animate(.5);
 assert.notEqual(bounds.setFromObject(creature).max.y,tall);
 creature.userData.animate(.5,{crouch:1});
 assert.ok(bounds.setFromObject(creature).max.y<tall*.75);
});
