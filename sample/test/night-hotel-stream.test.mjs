import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPalette, createHotelRoom, disposeHotel, hotelRoomSteps } from '../rooms/night-hotel/index.js';
import { prepareHotelRoom, runFor } from '../rooms/night-hotel/optimize.js';
import { planRoom, roomPositions } from '../rooms/night-hotel/room-plan.js';
import { mazePartitions } from '../rooms/night-hotel/layout.js';
import { perimeter } from '../rooms/night-hotel/world-map.js';
import { findPath, clearLine } from '../plugins/ai-companion/path.js';

const gradient = () => ({ addColorStop() {} });
const pixels = () => ({ data: new Uint8ClampedArray(256 * 256 * 4) });
const ctx = new Proxy({ createRadialGradient: gradient, getImageData: pixels, createImageData: pixels }, { get: (o,k) => o[k] ?? (() => {}), set: (o,k,v) => {o[k]=v;return true;} });
globalThis.document ??= { createElement: () => ({ getContext: () => ctx }) };
const releasePalette=palette=>{for(const mat of Object.values(palette)){mat.map?.dispose();mat.dispose();}};

test('streaming rooms stay detached until complete and cancelled work disposes only owned resources', () => {
  const scene = new THREE.Group(), palette = createPalette();
  const plan = planRoom(3, 1), layout = roomPositions(3)[0];
  let sharedDisposed = 0, disposed = 0;
  const dispose = THREE.BufferGeometry.prototype.dispose;
  THREE.BufferGeometry.prototype.dispose = function() { disposed++; return dispose.call(this); };
  for (const material of Object.values(palette)) {
    material.addEventListener('dispose', () => sharedDisposed++);
    material.map?.addEventListener('dispose', () => sharedDisposed++);
  }
  try {
    const partial = hotelRoomSteps(scene, palette, 1, plan, layout);
    assert.equal(partial.next().done, false);
    assert.equal(scene.children.length, 0);
    partial.return();
    assert.ok(disposed > 0);
    const early = disposed;
    assert.equal(scene.children.length, 0);
    const building = hotelRoomSteps(scene, palette, 1, plan, layout);
    let result=building.next(), yields=0;
    while(!result.done){yields++;assert.equal(scene.children.length,0);result=building.next();}
    assert.equal(scene.children[0], result.value.group);
    disposeHotel([result.value.group],palette);
    assert.ok(disposed-early>early);
    const after=disposed;
    const optimizing=prepareHotelRoom(palette,1,plan,layout);
    for(let n=0;n<=yields;n++)assert.equal(optimizing.next().done,false);
    optimizing.return();
    assert.ok(disposed>after);
    assert.equal(scene.children.length,0);
    let ready;
    runFor(prepareHotelRoom(palette,1,plan,layout),Infinity,room=>{ready=room;});
    assert.equal(ready.group.parent,null);
    disposeHotel([ready.group],palette);
    assert.equal(sharedDisposed,0);
  } finally {
    THREE.BufferGeometry.prototype.dispose=dispose;
    releasePalette(palette);
  }
});

test('seeded maze walls retain a walkable route to the exit, key and closet approaches', ()=>{
 const palette=createPalette(),scene=new THREE.Group(),patterns=new Set();
 let checked=0;
 try {
  for(let seed=0;seed<25&&checked<30;seed++){
   const layouts=roomPositions(seed);
   for(let i=0;i<layouts.length&&checked<30;i++){
    const plan=planRoom(seed,i+1);
    if(plan.layout!=='maze')continue;
    patterns.add(JSON.stringify(mazePartitions(plan.decorSeed)));
    const room=createHotelRoom(scene,palette,i+1,plan,layouts[i]);
    try {
     const boxes=[...room.colliders,...room.closets.map(c=>c.collider),...perimeter(room.layout)];
     const targets=[room.exit,...(plan.keyPlace?[room.keyTarget]:[]),...room.closets.map(c=>c.target)];
     for(const target of targets){
      const path=findPath(room.spawn,target,{boxes,bounds:room.bounds,radius:.25,
       done:p=>Math.hypot(p.x-target.x,p.z-target.z)<.65&&clearLine(p,target,boxes,0)});
      assert.ok(path,`unreachable seed ${seed}, room ${i+1}, target ${JSON.stringify(target)}`);
     }
     checked++;
    }finally{disposeHotel([room.group],palette);}
   }
  }
  assert.equal(checked,30);
  assert.ok(patterns.size>=8);
 }finally{releasePalette(palette);}
});
