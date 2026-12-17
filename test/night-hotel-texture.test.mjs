import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDoor, orientTextTexture, doorHandleAt } from '../sample/plugins/night-hotel/hotel.js';

test('door text counteracts a mirrored room without changing the hinge', () => {
  const old = globalThis.document;
  // 描画の中身は確かめないため、どの描画命令も何もしない関数として返す
  const context = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  const material = new THREE.MeshBasicMaterial();
  const palette = { trim: material, gold: material, wood: material };
  try {
    for (const mirror of [1, -1]) {
      const room = new THREE.Group();
      room.scale.x = mirror;
      const door = createDoor(room, palette, { label: '002', mirror });
      const plaque = door.pivot.children.find(mesh => mesh.material?.map);
      const map = plaque.material.map;
      assert.equal(map.repeat.x, mirror);
      assert.equal(map.offset.x, mirror === -1 ? 1 : 0);
      assert.equal(door.pivot.position.x, -.59);
      door.pivot.rotation.y = Math.PI / 2;
      assert.equal(map.repeat.x, mirror);
    }
    const map = orientTextTexture(new THREE.Texture(), -1);
    orientTextTexture(map, 1);
    assert.equal(map.repeat.x, 1);
    assert.equal(map.offset.x, 0);
  } finally {
    if (old === undefined) delete globalThis.document; else globalThis.document = old;
  }
});

import { fitArtModel } from '../sample/plugins/night-hotel/art.js';
test('fitted art keeps the exact collision footprint, top height and shared geometry',()=>{
 const template=new THREE.Group();
 const material=new THREE.MeshStandardMaterial({name:'lamp'});
 const geometry=new THREE.BoxGeometry(2,3,4);const mesh=new THREE.Mesh(geometry,material);
 mesh.position.set(5,6,-7);template.add(mesh);
 const bulb=new THREE.MeshStandardMaterial({emissive:0xffbe74});
 for(const yaw of [0,Math.PI/2]){
  const model=fitArtModel(template,{w:1.03,h:.68,d:.76,yaw,materials:{lamp:bulb}});
  model.updateMatrixWorld(true);const bounds=new THREE.Box3().setFromObject(model);
  assert.ok(Math.abs(bounds.min.y)<1e-6);assert.ok(Math.abs(bounds.max.y-.68)<1e-6);
  assert.ok(Math.abs(bounds.min.x+.515)<1e-6);assert.ok(Math.abs(bounds.max.z-.38)<1e-6);
  let clone;model.traverse(node=>{if(node.isMesh)clone=node;});assert.equal(clone.geometry,geometry);assert.equal(clone.material,bulb);
 }
 assert.equal(mesh.material,material);assert.equal(mesh.position.x,5);
});

test('both faces of door leaf have matching panels and reachable handles',()=>{
 const palette=Object.fromEntries(['wood','trim','gold','door','serviceDoor'].map(k=>[k,new THREE.MeshBasicMaterial()]));
 for(const service of [false,true])for(const mirror of [1,-1]){
  const parent=new THREE.Group();parent.scale.x=mirror;
  const door=createDoor(parent,palette,{label:'',service,mirror});
  assert.equal(door.handles.length,2);assert.equal(door.handle,door.handles[0]);
  const front=door.pivot.children.filter(n=>n.isMesh&&n.position.z>0);
  const rear=door.pivot.children.filter(n=>n.isMesh&&n.position.z<0);
  assert.equal(front.length,rear.length);
  for(const f of front)assert.ok(rear.some(r=>r.material===f.material&&r.position.x===f.position.x&&r.position.y===f.position.y&&r.position.z===-f.position.z&&JSON.stringify(r.geometry.parameters)===JSON.stringify(f.geometry.parameters)));
  for(const angle of [0,Math.PI/2]){
   door.pivot.rotation.y=angle;
   parent.updateMatrixWorld(true);
   for(const handle of door.handles)assert.equal(doorHandleAt(door,handle.getWorldPosition(new THREE.Vector3())),handle);
  }
  assert.equal(door.pivot.position.x,-.59);
 }
});

test('keyholes are present on both faces and nearest lock follows the leaf',()=>{
 const palette=Object.fromEntries(['wood','trim','gold','door','serviceDoor','dark'].map(k=>[k,new THREE.MeshBasicMaterial()]));
 const parent=new THREE.Group(),door=createDoor(parent,palette,{label:''});
 assert.equal(door.locks.length,2);
 for(const angle of [0,Math.PI/2]){door.pivot.rotation.y=angle;parent.updateMatrixWorld(true);for(const lock of door.locks)assert.equal(doorHandleAt(door,lock.getWorldPosition(new THREE.Vector3()),true),lock);}
});

import {keyModel,lockpickModel,lockFrame,unlockGrip,placeHandTool,resetHeldModels} from '../sample/plugins/night-hotel/items.js';
test('unlock tools align their tip with both lock faces, even on mirrored doors',()=>{
 const mat=new THREE.MeshBasicMaterial(),palette={wood:mat,trim:mat,gold:mat,dark:mat};
 for(const mirror of [-1,1]){
  const room=new THREE.Group();room.scale.x=mirror;room.rotation.y=.7;
  const door=createDoor(room,palette,{label:''});door.pivot.rotation.y=.5;
  for(const lock of door.locks)for(const code of ['K','P']){
   const model=code==='K'?keyModel():lockpickModel(),{mouth,normal}=lockFrame(lock);
   const grip=unlockGrip(lock,code,.018);
   placeHandTool(model,code,grip,normal.clone().negate(),Math.PI/2);
   const tip=code==='K'?new THREE.Vector3(.1175,0,0):new THREE.Vector3(0,0,.1365);
   assert.ok(model.localToWorld(tip).distanceTo(mouth.clone().addScaledVector(normal,-.018))<1e-6);
   assert.equal(model.visible,true);resetHeldModels(model);assert.equal(model.visible,false);
  }
 }
});

test('disposing item instances or rooms does not dispose cached key and pick resources',async()=>{
 const {keyModel,lockpickModel,lighterModel,disposeItem}=await import('../sample/plugins/night-hotel/items.js');
 const {disposeHotel}=await import('../sample/plugins/night-hotel/hotel.js');
 for(const make of [keyModel,lockpickModel]){
  const a=make(),b=make();const geo=b.children[0].geometry,mat=b.children[0].material;let disposed=0;
  const onDispose=()=>disposed++;geo.addEventListener('dispose',onDispose);mat.addEventListener('dispose',onDispose);
  const scene=new THREE.Group();scene.add(a,b);disposeItem(a);assert.equal(a.parent,null);assert.equal(disposed,0);
  const room=new THREE.Group();room.add(make());disposeHotel([room]);assert.equal(disposed,0);
  assert.equal(make().children[0].geometry,geo);assert.equal(b.parent,scene);
  geo.removeEventListener('dispose',onDispose);mat.removeEventListener('dispose',onDispose);
 }
 const unique=lighterModel();let disposed=0;unique.children[0].geometry.addEventListener('dispose',()=>disposed++);disposeItem(unique);assert.equal(disposed,1);
});

test('door slab stays solid after batching, mirroring and disposal of another door',async()=>{
 const {optimizeRoom}=await import('../sample/plugins/night-hotel/optimize.js');
 const {disposeHotel}=await import('../sample/plugins/night-hotel/hotel.js');
 const palette=Object.fromEntries(['wood','trim','gold','door','serviceDoor'].map(k=>[k,new THREE.MeshStandardMaterial()]));
 for(const service of [false,true])for(const mirror of [-1,1]){
  const group=new THREE.Group();group.scale.x=mirror;group.rotation.y=Math.PI/2;
  const door=createDoor(group,palette,{label:'',service});
  const other=new THREE.Group(),old=createDoor(other,palette,{label:'',service});
  assert.notEqual(door.leaf.geometry,old.leaf.geometry);
  let disposed=0;door.leaf.geometry.addEventListener('dispose',()=>disposed++);
  disposeHotel([other],palette);assert.equal(disposed,0);
  const creature=new THREE.Group();group.add(creature);
  optimizeRoom({group,creature,door,sideDoors:[]});
  assert.equal(door.leaf.parent,door.pivot);
  assert.equal(door.leaf.material.transparent,false);assert.equal(door.leaf.material.depthWrite,true);
  for(const angle of [0,.4,Math.PI/2]){
   door.pivot.rotation.y=angle;group.updateMatrixWorld(true);
   for(const x of [.1,.59,1.08])for(const y of [.25,.95,1.4,2.1])for(const face of [-1,1]){
    const origin=door.pivot.localToWorld(new THREE.Vector3(x,y,face*.8));
    const end=door.pivot.localToWorld(new THREE.Vector3(x,y,-face*.8));
    const ray=new THREE.Raycaster(origin,end.clone().sub(origin).normalize(),0,origin.distanceTo(end));
    assert.ok(ray.intersectObject(door.leaf,false).length>0,'solid door must block rays on either face');
   }
  }
  disposeHotel([group],palette);assert.equal(disposed,1);
 }
});

test('door trim geometry is shared locally but not disposed by another room',async()=>{
 const {disposeHotel}=await import('../sample/plugins/night-hotel/hotel.js');
 const {optimizeRoom}=await import('../sample/plugins/night-hotel/optimize.js');
 const material=new THREE.MeshStandardMaterial();
 const palette={wood:material,trim:material,gold:material};
 const group=new THREE.Group(),other=new THREE.Group();
 const a=createDoor(group,palette,{label:''}),b=createDoor(other,palette,{label:''});
 const geometry=a.frame.children[0].geometry;
 assert.equal(geometry,a.frame.children.find(n=>n.isMesh&&n.position.x===.67&&n.position.y===1.17).geometry);
 assert.notEqual(geometry,b.frame.children[0].geometry);
 let disposed=0;geometry.addEventListener('dispose',()=>disposed++);
 disposeHotel([other],palette);assert.equal(disposed,0);
 const creature=new THREE.Group();group.add(creature);
 optimizeRoom({group,creature,door:a,sideDoors:[]});
 disposeHotel([group],palette);assert.equal(disposed,1);
 disposeHotel([group],palette);assert.equal(disposed,1);
});
