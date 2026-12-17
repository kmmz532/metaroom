import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createPresence} from '../sample/plugins/night-hotel/presence.js';
test('presence silhouettes and animations stay distinct and bounded',()=>{
 const profiles={};
 for(const kind of ['rush','echo','hush']){
  const rig=createPresence(kind),bounds=new THREE.Box3();
  rig.userData.animate(.2,{reduced:true});profiles[kind]=bounds.setFromObject(rig).getSize(new THREE.Vector3());
  let meshes=0;rig.traverse(n=>{if(n.isMesh)meshes++;});assert.ok(meshes>=8&&meshes<=35);
  for(let i=0;i<20;i++){rig.userData.animate(i*.1,{attack:i/20,returning:true});const b=bounds.setFromObject(rig);assert.ok([...b.min.toArray(),...b.max.toArray()].every(Number.isFinite));assert.ok(b.getSize(new THREE.Vector3()).length()<3);}
  rig.userData.animate(4,{reduced:true});const a=bounds.setFromObject(rig).clone();rig.userData.animate(9,{reduced:true});assert.ok(a.min.distanceTo(bounds.setFromObject(rig).min)<1e-6);
 }
 assert.ok(profiles.rush.z>profiles.echo.z);assert.ok(profiles.echo.y>profiles.rush.y);
 assert.ok(profiles.hush.x>profiles.echo.x);
});
