import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createRemoteBeams} from '../sample/plugins/night-hotel/flashlight.js';

test('remote flashlight pool illuminates the scene without changing the shader light count',()=>{
 const scene=new THREE.Scene(),pool=createRemoteBeams(scene);
 assert.equal(pool.lights.length,3);
 assert.ok(pool.lights.every(l=>!l.visible&&l.intensity===0));
 pool.show();
 const pos=new THREE.Vector3(2,1,3),dir=new THREE.Vector3(0,-.6,.8);
 pool.begin();pool.illuminate(pos,dir,.5);pool.illuminate(pos,dir,2);
 assert.equal(pool.lights[0].intensity,12);
 assert.equal(pool.lights[1].intensity,24);
 assert.equal(pool.lights[2].intensity,0);
 assert.ok(pool.lights[0].target.position.distanceTo(pos.clone().addScaledVector(dir,6.19))<1e-6);
 pool.begin();
 assert.ok(pool.lights.every(l=>l.visible&&l.intensity===0));
 pool.hide();
 assert.ok(pool.lights.every(l=>!l.visible));
 pool.dispose();assert.equal(scene.children.length,0);
});
