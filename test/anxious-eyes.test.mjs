import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {anxiousGaze,AnxiousEyes} from '../src/avatar/anxious-eyes.js';
test('anxious eye motion stays bounded, changes targets, and vanishes at zero intensity',()=>{
 const values=new Set();
 for(let i=0;i<200;i++){const p=anxiousGaze(i*.037,1);assert.ok(Math.abs(p.yaw)<=.36&&Math.abs(p.pitch)<=.105);values.add(p.yaw);}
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

test('fear gaze visits clearly opposite targets with fixation pauses',()=>{
 assert.ok(anxiousGaze(.18,1).yaw<-.25);assert.ok(anxiousGaze(.45,1).yaw>.3);
 assert.deepEqual(anxiousGaze(.15,1),anxiousGaze(.22,1));
});
test('native VRM gaze uses degrees and restores the original LookAt state',()=>{
 const lookAt={applier:{},yaw:7,pitch:-2,autoUpdate:true};const eyes=new AnxiousEyes();
 assert.equal(eyes.updateVrm(.1,{lookAt},1),true);assert.equal(lookAt.autoUpdate,false);
 assert.ok(lookAt.yaw<-15);assert.ok(Math.abs(lookAt.pitch)<8);
 for(let i=0;i<4;i++)eyes.updateVrm(.1,{lookAt},1);
 assert.ok(lookAt.yaw>15);
 eyes.updateVrm(.1,{lookAt},0);assert.deepEqual(lookAt,{applier:{},yaw:7,pitch:-2,autoUpdate:true});
 assert.equal(eyes.updateVrm(.1,null,1),false);
});
test('switching VRM models restores the previous model and MMD combined eye control is supported',()=>{
 const eyes=new AnxiousEyes(),lookAt={applier:{},yaw:0,pitch:0,autoUpdate:true};
 eyes.updateVrm(.1,{lookAt},1);eyes.updateVrm(.1,null,1);assert.equal(lookAt.autoUpdate,true);assert.equal(lookAt.yaw,0);
 const root=new THREE.Group(),bone=new THREE.Bone();bone.name='両目';root.add(bone);
 const q=bone.quaternion.clone();eyes.update(.1,root,null,root,1);assert.ok(bone.quaternion.angleTo(q)>.1);
 eyes.update(.1,root,null,root,0);assert.ok(bone.quaternion.angleTo(q)<1e-7);
});

import { VRMExpression, VRMExpressionManager, VRMExpressionMorphTargetBind, VRMLookAtExpressionApplier, VRMLookAtRangeMap } from '@pixiv/three-vrm';
import { annotateSharedGaze, createSharedGaze, gazeSampleTime } from '../src/avatar/shared-gaze.js';
test('shared expression gaze uses actual VRM applier, model ranges and override rules',()=>{
 const source=new THREE.Group(),mesh=new THREE.Mesh();
 mesh.morphTargetInfluences=[0,0];source.add(mesh);
 const manager=new VRMExpressionManager();
 for(const [i,name] of ['lookLeft','lookRight'].entries()){
  const e=new VRMExpression(name);e.addBind(new VRMExpressionMorphTargetBind({primitives:[mesh],index:i,weight:1}));manager.registerExpression(e);
 }
 const ranges=Array.from({length:4},()=>new VRMLookAtRangeMap(30,1));
 const applier=new VRMLookAtExpressionApplier(manager,...ranges);
 const target=source.clone(true);target.children[0].morphTargetInfluences=[0,0];
 annotateSharedGaze(source,target,{root:source,vrm:{scene:source,expressionManager:manager,lookAt:{applier}}},(_src,dst)=>{dst.userData.sharedVrmModel=1;});
 const remoteManager=new VRMExpressionManager(),remote=createSharedGaze(target,remoteManager);
 assert.ok(remote);
 for(const yaw of [-20,20,0]){
  applier.applyYawPitch(yaw,0);manager.update();remote.applyYawPitch(yaw,0);remoteManager.update();
  assert.deepEqual(target.children[0].morphTargetInfluences,mesh.morphTargetInfluences);
 }
 const surprised=new VRMExpression('surprised');surprised.overrideLookAt='block';remoteManager.registerExpression(surprised);remoteManager.setValue('surprised',1);
 remote.applyYawPitch(20,0);remoteManager.update();assert.deepEqual(target.children[0].morphTargetInfluences,[0,0]);
 target.userData.sharedGaze.ranges[1]=[0,Infinity];assert.equal(createSharedGaze(target,new VRMExpressionManager()),null);
});
test('gaze samples use sender phase and bounded packet age',()=>{
 assert.equal(gazeSampleTime(.3,.2),.5);assert.equal(gazeSampleTime(.3,100),2.3);
 assert.equal(gazeSampleTime(-1,0),null);assert.equal(gazeSampleTime(Infinity,0),null);
 const eyes=new AnxiousEyes(),root=new THREE.Group(),bone=new THREE.Bone();bone.name='両目';root.add(bone);
 eyes.update(.1,root,null,root,1,null,.18);const q=bone.quaternion.clone();
 eyes.update(.1,root,null,root,1,null,.18);assert.ok(bone.quaternion.angleTo(q)<1e-7);
});

test('optional VRM eye mapping falls back to named eye bones',()=>{
 const root=new THREE.Group(),left=new THREE.Bone(),right=new THREE.Bone();
 left.name='LeftEye';right.name='RightEye';root.add(left,right);
 const humanoid={getRawBoneNode:()=>null},eyes=new AnxiousEyes();
 const base=left.quaternion.clone();
 eyes.update(.18,root,humanoid,root,1);
 assert.ok(left.quaternion.angleTo(base)>.1);
 eyes.update(.1,root,humanoid,root,0);
 assert.ok(left.quaternion.angleTo(base)<1e-7);
});
test('reduced-strength gaze retains alternating targets',()=>{
 assert.ok(anxiousGaze(.18,.35).yaw<-.08);
 assert.ok(anxiousGaze(.45,.35).yaw>.1);
});
