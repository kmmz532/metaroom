import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {anxiousGaze,AnxiousEyes} from '../src/avatar/anxious-eyes.js';
test('anxious eye motion stays bounded, changes targets, and vanishes at zero intensity',()=>{
 const values=new Set();
 for(let i=0;i<200;i++){const p=anxiousGaze(i*.037,1);assert.ok(Math.abs(p.yaw)<=.19&&Math.abs(p.pitch)<=.085);values.add(p.yaw);}
 assert.ok(values.size>20);assert.ok(Math.abs(anxiousGaze(1,0).yaw)===0);
});
test('recognized eye bones return to their original pose after fear',()=>{
 const root=new THREE.Group(),left=new THREE.Bone(),right=new THREE.Bone();
 left.name='左目';right.name='右目';root.add(left,right);
 const base=left.quaternion.clone(),eyes=new AnxiousEyes();
 eyes.update(.1,root,null,root,1);
 assert.ok(left.quaternion.angleTo(base)>0);
 eyes.update(.1,root,null,root,0);
 assert.ok(left.quaternion.angleTo(base)<1e-7);
});
