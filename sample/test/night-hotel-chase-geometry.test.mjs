import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createHotelRoom,createPalette,disposeHotel} from '../rooms/night-hotel/index.js';
import { roomPositions, planRoom } from '../rooms/night-hotel/room-plan.js';
import {localToWorld,entryLocal,exitLocal,perimeter} from '../rooms/night-hotel/world-map.js';
import {chaseVisualRoute} from '../rooms/night-hotel/chase-layout.js';

const pixels=()=>({data:new Uint8ClampedArray(256*256*4)});
const ctx=new Proxy({createRadialGradient:()=>({addColorStop(){}}),getImageData:pixels,createImageData:pixels}, {get:(o,k)=>o[k]??(()=>{}),set:(o,k,v)=>{o[k]=v;return true;}});
const near=(b,p,r=.25)=>p.x+r>b.minX&&p.x-r<b.maxX&&p.z+r>b.minZ&&p.z-r<b.maxZ;
test('actual chase room meshes and colliders leave a clear lateral connection in both directions',()=>{
 const old=globalThis.document;
 globalThis.document={createElement:()=>({getContext:()=>ctx})};
 try{
  const directions=new Set();
  for(let seed=0;seed<100&&directions.size<2;seed++){
   const positions=roomPositions(seed),p=positions[31];
   if(!p.bend||directions.has(p.bend))continue;
   directions.add(p.bend);
   const scene=new THREE.Group(),palette=createPalette();
   const a=createHotelRoom(scene,palette,32,planRoom(seed,32),p),next=positions[32];
   const b=createHotelRoom(scene,palette,33,planRoom(seed,33),next);
   try{
    a.group.visible=b.group.visible=true;
    a.door.pivot.rotation.y=Math.PI/2;
    scene.updateMatrixWorld(true);
    const entry=entryLocal(next),exit=exitLocal(p);
    const inside=localToWorld(p,{x:exit.x-p.bend*.55,z:exit.z});
    const outside=localToWorld(next,{x:entry.x,z:entry.z-.55});
    const origin=new THREE.Vector3(inside.x,1.2,inside.z),end=new THREE.Vector3(outside.x,1.2,outside.z);
    const ray=new THREE.Raycaster(origin,end.clone().sub(origin).normalize(),0,origin.distanceTo(end));
    const meshes=[];scene.traverseVisible(n=>{if(n.isMesh)meshes.push(n);});
    assert.equal(ray.intersectObjects(meshes,false).length,0,'the real opening is not blocked by wall or door meshes');
    const obstacles=[...a.colliders,...perimeter(p,{rearOpen:true,exitOpen:true}),...perimeter(next,{rearOpen:true,exitOpen:false})];
    for(let i=0;i<=150;i++){
     const route=chaseVisualRoute(p,32,p.centre+p.depth/2-i*p.depth/150);
     const point=localToWorld(p,route);
     assert.ok(!obstacles.some(b=>near(b,point)),`route obstructed at seed ${seed}, sample ${i}`);
    }
    for(let i=0;i<=20;i++){
     const point={x:inside.x+(outside.x-inside.x)*i/20,z:inside.z+(outside.z-inside.z)*i/20};
     assert.ok(![...obstacles,...b.colliders].some(box=>near(box,point)));
    }
    const decoy=a.decoy.frame.getWorldPosition(new THREE.Vector3());
    assert.ok(a.colliders.some(box=>near(box,decoy,0)));
   }finally{disposeHotel([a.group,b.group],palette);for(const mat of Object.values(palette)){mat.map?.dispose();mat.dispose();}}
  }
  assert.equal(directions.size,2);
 }finally{if(old===undefined)delete globalThis.document;else globalThis.document=old;}
});
