import * as THREE from 'three';
import { rotateBoneWorld } from './pose.js';

// Alternating fixation targets and short saccades, not perpetual sinusoidal motion.
// Angles are artistic tuning; VRM's LookAt range maps determine the final pose.
const FIXATIONS=[
 {yaw:-.32,pitch:.035,dwell:.27},{yaw:.36,pitch:-.045,dwell:.34},
 {yaw:-.23,pitch:.105,dwell:.23},{yaw:.30,pitch:.015,dwell:.40},
 {yaw:.02,pitch:-.09,dwell:.23},{yaw:-.35,pitch:-.025,dwell:.32},
 {yaw:.25,pitch:.08,dwell:.26}
];
const PERIOD=FIXATIONS.reduce((sum,f)=>sum+f.dwell,0);
export function anxiousGaze(time,strength){
 const s=Math.min(1,Math.max(0,Number.isFinite(strength)?strength:0));
 let elapsed=Math.max(0,Number.isFinite(time)?time:0)%PERIOD;
 let index=0;
 while(index<FIXATIONS.length-1&&elapsed>=FIXATIONS[index].dwell){elapsed-=FIXATIONS[index].dwell;index++;}
 const next=FIXATIONS[index],prev=FIXATIONS[(index+FIXATIONS.length-1)%FIXATIONS.length];
 const blend=Math.min(1,elapsed/.07),smooth=blend*blend*(3-2*blend);
 return {yaw:THREE.MathUtils.lerp(prev.yaw,next.yaw,smooth)*s,pitch:THREE.MathUtils.lerp(prev.pitch,next.pitch,smooth)*s};
}
// Shared by the sender's VRM and the reconstructed receiver-side applier.
export function gazeAngles(time,strength){
 const {yaw,pitch}=anxiousGaze(time,strength);
 return {yaw:THREE.MathUtils.radToDeg(yaw),pitch:THREE.MathUtils.radToDeg(pitch)};
}
export function gazeStrength(value,reduced=false){
 return THREE.MathUtils.clamp(Number.isFinite(value)?value:0,0,1)*(reduced?.35:1);
}
function eyeNodes(root,humanoid){
 if(humanoid){
  const mapped=['leftEye','rightEye'].map(name=>humanoid.getRawBoneNode?.(name)).filter(n=>n?.parent);
  if(mapped.length===2)return mapped;
 }
 const sides={left:[],right:[]},both=[];
 root?.traverse(n=>{
  if(!n.isBone||!n.parent)return;
  const name=n.name.normalize('NFKC').replace(/[ ._-]/g,'').toLowerCase(),semantic=n.userData.sharedHumanoid;
  if(semantic==='leftEye'||/^(左目|lefteye|eyel|leye|jbipleye)$/.test(name))sides.left.push(n);
  else if(semantic==='rightEye'||/^(右目|righteye|eyer|reye|jbipreye)$/.test(name))sides.right.push(n);
  else if(/^(両目|botheyes|eyescontrol)$/.test(name))both.push(n);
 });
 const pair=[...sides.left,...sides.right];
 if(sides.left.length===1&&sides.right.length===1)return pair;
 return both.length===1?both:[];
}
export class AnxiousEyes {
 constructor(){this.root=null;this.humanoid=null;this.entries=[];this.time=0;this.active=false;this.native=null;this.axis=new THREE.Vector3();this.q=new THREE.Quaternion();this.heading=new THREE.Quaternion();}
 restore(){if(this.active)for(const e of this.entries)e.bone.quaternion.copy(e.base);this.active=false;}
 releaseNative(){
  if(!this.native)return;
  const {look,yaw,pitch,autoUpdate}=this.native;
  look.yaw=yaw;look.pitch=pitch;look.autoUpdate=autoUpdate;this.native=null;this.time=0;
 }
 // Call before vrm.update(): its own applier handles bone and expression LookAt,
 // including model-specific angle ranges and VRM0/1 coordinate conventions.
 updateVrm(dt,vrm,strength){
  const look=vrm?.lookAt;
  if(this.native&&this.native.look!==look)this.releaseNative();
  if(!look?.applier||!Number.isFinite(look.yaw)||!Number.isFinite(look.pitch))return false;
  this.restore();
  if(!(strength>0)){this.releaseNative();return true;}
  if(!this.native){
   this.native={look,yaw:look.yaw,pitch:look.pitch,autoUpdate:look.autoUpdate};
   this.time=0;
  }
  look.autoUpdate=false;
  this.time+=Math.max(0,Math.min(dt,.1));
  const {yaw,pitch}=gazeAngles(this.time,strength);
  look.yaw=yaw;look.pitch=pitch;
  return true;
 }
 update(dt,root,humanoid,actor,strength,head=null,sampleTime=null){
  this.releaseNative();
  if(root!==this.root||humanoid!==this.humanoid){this.restore();this.root=root;this.humanoid=humanoid;this.entries=eyeNodes(root,humanoid).map(bone=>({bone,base:bone.quaternion.clone()}));this.time=0;}
  if(!(strength>0)||!root||!actor||!this.entries.length){this.restore();this.time=0;return;}
  if(!this.active){for(const e of this.entries)e.base.copy(e.bone.quaternion);this.active=true;}
  this.time=Number.isFinite(sampleTime)&&sampleTime>=0?sampleTime:this.time+Math.max(0,Math.min(dt,.1));
  const {yaw,pitch}=anxiousGaze(this.time,strength);
  (head?.isObject3D?head:actor).getWorldQuaternion(this.heading);
  for(const e of this.entries){
   e.bone.quaternion.copy(e.base);
   this.axis.set(0,1,0).applyQuaternion(this.heading);this.q.setFromAxisAngle(this.axis,yaw);rotateBoneWorld(e.bone,this.q);
   this.axis.set(1,0,0).applyQuaternion(this.heading);this.q.setFromAxisAngle(this.axis,pitch);rotateBoneWorld(e.bone,this.q);
  }
 }
}
