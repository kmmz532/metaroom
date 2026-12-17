import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDoor, orientTextTexture } from '../sample/plugins/night-hotel/hotel.js';

test('door text counteracts a mirrored room without changing the hinge', () => {
  const old = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, strokeRect() {}, fillText() {} }) }) };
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
