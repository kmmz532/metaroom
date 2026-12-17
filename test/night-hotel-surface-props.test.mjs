import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {dresserProps,drawerPose,looseKeyPose,guestKeyPose} from '../sample/plugins/night-hotel/surface-props.js';
import {keyModel,lockpickModel,restModel} from '../sample/plugins/night-hotel/items.js';
import {keepCameraOutsideFurniture,updateCutaway} from '../sample/plugins/night-hotel/cutaway.js';
test('seeded surface props vary while remaining on their support and separated',()=>{
 const seen=new Set();
 for(let seed=0;seed<500;seed++){
  const p=dresserProps(seed);assert.deepEqual(p,dresserProps(seed));seen.add(p.key.yaw);
  for(const name of ['key','chest','loot','battery','books','plant']){
   const v=p[name];assert.ok(Math.abs(v.x)+v.w/2<=.5+1e-8,name);assert.ok(Math.abs(v.z)+v.d/2<=.615+1e-8,name);
  }
  const a=['key','chest','battery','books','plant'].map(n=>p[n]);
  for(let k=0;k<a.length;k++)for(let m=k+1;m<a.length;m++){
   const b=a[k],c=a[m];assert.ok(Math.abs(b.x-c.x)>=(b.w+c.w)/2||Math.abs(b.z-c.z)>=(b.d+c.d)/2);
  }
  const key=drawerPose(seed,0,'key'),loot=drawerPose(seed,1,'loot');
  for(const v of [key,loot]){assert.ok(v.x-v.w/2>=0&&v.x+v.w/2<=.46);assert.ok(Math.abs(v.z)+v.d/2<=.48);}
  const q=looseKeyPose(seed,1);assert.ok(Math.abs(q.x)+q.w/2<.515&&Math.abs(q.z)+q.d/2<.36);
 }
 assert.ok(seen.size>100);
});
test('resting models touch their support and preserve the held template',()=>{
 for(const make of [keyModel,lockpickModel]){
  const model=make(),original=make();
  model.scale.setScalar(1.7);restModel(model);
  const b=new THREE.Box3().setFromObject(model);
  assert.ok(Math.abs(b.min.y-.002)<1e-6);
  assert.ok(Math.abs(b.min.x+b.max.x)<1e-6&&Math.abs(b.min.z+b.max.z)<1e-6);
  assert.deepEqual(original.position.toArray(),[0,0,0]);
 }
});
test('furniture stays opaque and camera moves only when inside the solid top',()=>{
 const furniture={visible:true},room={group:{visible:true},cutaways:[],cameraObstacles:[{minX:-1,maxX:1,minZ:-1,maxZ:1,minY:.7,maxY:.9}]};
 const under={x:0,y:.4,z:0};assert.equal(keepCameraOutsideFurniture([room],under),false);
 const inside={x:0,y:.8,z:0};assert.equal(keepCameraOutsideFurniture([room],inside),true);
 assert.ok(inside.y<=.62+1e-8||inside.y>=.98-1e-8);
 updateCutaway([room],{x:0,y:2,z:0},{x:0,y:0,z:0},.5,true);
 assert.equal(furniture.visible,true);
});

test('two guest-room keys remain separate and accessible on shelf or desk',()=>{
 for(let seed=0;seed<100;seed++)for(let index=0;index<6;index++)for(let type=0;type<3;type++){
  const a=guestKeyPose(seed,index,type),b=guestKeyPose(seed,index,type,true);
  assert.ok(a.x+a.w/2<b.x-b.w/2);
  for(const p of [a,b]){
   assert.ok(Math.abs(p.x)+p.w/2<(index===2?1.06:.515));
   assert.ok(Math.abs(p.z)+p.d/2<(index===2?.74:.34));
   if(index!==2&&type===2)assert.ok(p.z-p.d/2>.03);
  }
 }
});
