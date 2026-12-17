import {test} from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';
import {createChaseCreature} from '../sample/plugins/night-hotel/chase-creature.js';
import {chaseVisualRoute,chaseLayout,chaseLowPass} from '../sample/plugins/night-hotel/chase-layout.js';
import {roomPositions} from '../sample/plugins/night-hotel/game.js';
test('articulated creature lowers its silhouette for an underpass',()=>{
 const creature=createChaseCreature(),bounds=new THREE.Box3();let count=0;creature.traverse(n=>{if(n.isMesh)count++;});
 assert.ok(count>30);creature.userData.animate(.2);const tall=bounds.setFromObject(creature).max.y;
 creature.userData.animate(.2,{crouch:1});const low=bounds.setFromObject(creature).max.y;
 assert.ok(low<tall*.75);assert.ok(Number.isFinite(low));
});
test('visual path meets shared thresholds and clear lanes',()=>{
 for(let seed=0;seed<10;seed++)for(let n=30;n<=34;n++){
  const p=roomPositions(seed)[n-1];
  assert.ok(Math.abs(chaseVisualRoute(p,n,p.centre+p.depth/2).x-p.entryX)<1e-7);
  assert.ok(Math.abs(chaseVisualRoute(p,n,p.centre-p.depth/2).x-p.exitX)<1e-7);
  for(const o of chaseLayout(n)){const x=chaseVisualRoute(p,n,p.centre+o.z).x;assert.ok(Math.abs(x-o.x*p.mirror)>o.w/2);}
  const low=chaseLowPass(n);if(low)assert.equal(chaseVisualRoute(p,n,p.centre+low.z).crouch,1);
 }
});
