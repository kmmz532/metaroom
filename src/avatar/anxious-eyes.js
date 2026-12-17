import * as THREE from 'three';
import { rotateBoneWorld } from './pose.js';
// Bounded, intermittent saccades with a pause between targets. Angles are
// artistic tuning, not a calibrated model of human eye tracking.
export function anxiousGaze(time,strength){
 const s=Math.min(1,Math.max(0,Number.isFinite(strength)?strength:0));
 const interval=.57,step=Math.floor(Math.max(0,time)/interval),f=(Math.max(0,time)%interval)/interval;
 const target=n=>{const x=Math.sin(n*12.9898+4.2)*43758.5453;return (x-Math.floor(x))*2-1;};
 const blend=Math.min(1,f/.18),smooth=blend*blend*(3-2*blend);
 return {yaw:THREE.MathUtils.lerp(target(step-1),target(step),smooth)*.19*s,
 pitch:THREE.MathUtils.lerp(target(step+47),target(step+48),smooth)*.085*s};
}
function eyeNodes(root,humanoid){
 if(humanoid)return ['leftEye','rightEye'].map(name=>humanoid.getRawBoneNode?.(name)).filter(Boolean);
 const nodes=[];
 root?.traverse(n=>{if(n.isBone&&(/^(左目|右目|leftEye|rightEye|eye[_. -][lr]|[lr][_. -]eye)$/i.test(n.name)||['leftEye','rightEye'].includes(n.userData.sharedHumanoid)))nodes.push(n);});
 // Ambiguous names are not a reliable eye rig.
 return nodes.length===2?nodes:[];
}
export class AnxiousEyes {
 constructor(){this.root=null;this.humanoid=null;this.entries=[];this.time=0;this.active=false;this.axis=new THREE.Vector3();this.q=new THREE.Quaternion();this.heading=new THREE.Quaternion();}
 restore(){if(this.active)for(const e of this.entries)e.bone.quaternion.copy(e.base);this.active=false;}
 update(dt,root,humanoid,actor,strength,head=null){
  if(root!==this.root||humanoid!==this.humanoid){this.restore();this.root=root;this.humanoid=humanoid;this.entries=eyeNodes(root,humanoid).map(bone=>({bone,base:bone.quaternion.clone()}));this.time=0;}
  if(!(strength>0)||!root||!actor||!this.entries.length){this.restore();this.time=0;return;}
  if(!this.active){for(const e of this.entries)e.base.copy(e.bone.quaternion);this.active=true;}
  this.time+=Math.max(0,Math.min(dt,.1));
  const {yaw,pitch}=anxiousGaze(this.time,strength);
  // Raw eyes are oriented in head space, not an assumed bone-local axis.
  (head?.isObject3D?head:actor).getWorldQuaternion(this.heading);
  for(const e of this.entries){
   e.bone.quaternion.copy(e.base);
   this.axis.set(0,1,0).applyQuaternion(this.heading);this.q.setFromAxisAngle(this.axis,yaw);rotateBoneWorld(e.bone,this.q);
   this.axis.set(1,0,0).applyQuaternion(this.heading);this.q.setFromAxisAngle(this.axis,pitch);rotateBoneWorld(e.bone,this.q);
  }
 }
}
