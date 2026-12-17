import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {architecturalBox,buildWall,panelSpans} from '../sample/plugins/night-hotel/walls.js';
import {batchRoom} from '../sample/plugins/night-hotel/render.js';
test('wallpaper UV scale is constant across widths and adjacent wall segments',()=>{
 const parent=new THREE.Group(),material=new THREE.MeshBasicMaterial();
 const a=architecturalBox(parent,material,0,1.4,0,2,2.8,.12,[.5,.5]);
 const b=architecturalBox(parent,material,4,1.4,0,6,2.8,.12,[.5,.5]);
 for(const [mesh,length] of [[a,2],[b,6]]){
  const {normal,uv}=mesh.geometry.attributes;const values=[];
  for(let i=0;i<normal.count;i++)if(normal.getZ(i)>.5)values.push(uv.getX(i));
  assert.ok(Math.abs(Math.max(...values)-Math.min(...values)-length/.5)<1e-6);
 }
 const uvRange=mesh=>{const {normal,uv}=mesh.geometry.attributes;const v=[];for(let i=0;i<normal.count;i++)if(normal.getZ(i)>.5)v.push(uv.getX(i));return [Math.min(...v),Math.max(...v)];};
 assert.equal(uvRange(a)[1],uvRange(b)[0]);
});
test('panels fit their segment and wall detailing can be batched',()=>{
 for(const length of [.3,.45,1,3.9,15]){
  for(const {centre,width} of panelSpans(length)){
   assert.ok(width>0);assert.ok(Math.abs(centre)+width/2<=length/2);
  }
 }
 const palette=Object.fromEntries(['wood','trim','molding'].map(k=>[k,new THREE.MeshBasicMaterial()]));
 const wall=new THREE.MeshBasicMaterial(),group=new THREE.Group();
 buildWall(group,palette,wall,{x:0,z:0,length:9,faces:[-1,1]});
 const before=group.children.length;assert.ok(before>30);
 group.updateMatrixWorld(true);const b=new THREE.Box3().setFromObject(group);
 assert.ok(b.max.z<.18&&b.min.z>-.18);assert.ok(Math.abs(b.max.x-4.5)<1e-6);
 batchRoom(group);assert.equal(group.children.length,4);
 const service=new THREE.Group();buildWall(service,palette,wall,{x:0,z:0,length:9,service:true});
 assert.ok(service.children.length<before);
});
