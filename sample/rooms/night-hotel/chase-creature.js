import * as THREE from 'three';
import { CHASE_GAIT_RATE } from './chase-layout.js';

// Original articulated apparition: tapered limbs, exposed ribs and a fractured mask.
// Allocate the rig only when needed. Root origin is on the floor.
export function createChaseCreature({ skinColor = 0x201b23, tendonColor = 0x47343a, maskColor = 0x918377, glowColor = 0xffb96c, noh = false } = {}){
 const root=new THREE.Group(),body=new THREE.Group();root.add(body);
 const skin=new THREE.MeshStandardMaterial({color:skinColor,roughness:.42,metalness:.12});
 const tendon=new THREE.MeshStandardMaterial({color:tendonColor,roughness:.66});
 const mask=new THREE.MeshStandardMaterial({color:maskColor,roughness:.86});
 const black=new THREE.MeshBasicMaterial({color:0x09070b});
 const glow=new THREE.MeshBasicMaterial({color:glowColor});
 const sphere=new THREE.SphereGeometry(1,16,12);
 const mesh=(parent,geo,mat,x,y,z)=>{const n=new THREE.Mesh(geo,mat);n.position.set(x,y,z);parent.add(n);return n;};
 const ball=(p,mat,x,y,z,sx,sy,sz)=>{const n=mesh(p,sphere,mat,x,y,z);n.scale.set(sx,sy,sz);return n;};
 const joint=(p,x,y,z)=>{const n=new THREE.Group();n.position.set(x,y,z);p.add(n);return n;};
 const taper=(p,mat,len,r0,r1)=>mesh(p,new THREE.CylinderGeometry(r0,r1,len,10),mat,0,-len/2,0);
 const hips=joint(body,0,1.0,0);
 ball(hips,skin,0,0,0,.22,.20,.17);
 const spine=joint(hips,0,.10,0);
 ball(spine,skin,0,.31,0,.30,.43,.18);
 for(const side of [-1,1])for(let i=0;i<4;i++){
  const rib=ball(spine,tendon,side*(.14+i*.013),.16+i*.10,.136,.13,.026,.034);rib.rotation.z=side*(.26-i*.055);
 }
 const head=joint(spine,0,.79,.055);
 ball(head,skin,0,.08,0,.19,.25,.18);
 const face=ball(head,mask,0,.09,.11,.155,.19,.105);
 face.rotation.z=-.075;
 for(const side of [-1,1]){
  const socket=ball(head,black,side*.065,.13,.197,.046,.051,.018);socket.rotation.z=side*.18;
  ball(head,glow,side*.065,.13,.213,.014,.027,.008);
 }
 ball(head,black,.005,-.025,.19,.060,.047,.018);
 const split=mesh(head,new THREE.BoxGeometry(.012,.19,.012),black,.045,.16,.213);split.rotation.z=-.34;
 if(noh){
  // A small pointed crown, lacquer-red brows and a pale mask distinguish the ryokan pursuer.
  const red=new THREE.MeshStandardMaterial({color:0x7f231b,roughness:.7});
  for(const side of [-1,1]){
   const brow=ball(head,red,side*.066,.185,.196,.055,.012,.018);brow.rotation.z=side*.28;
   const horn=mesh(head,new THREE.ConeGeometry(.041,.19,8),mask,side*.10,.28,.06);horn.rotation.z=-side*.22;
  }
  ball(head,red,0,-.019,.204,.038,.018,.012);
 }
 const limbs=[];
 for(const side of [-1,1]){
  const shoulder=joint(spine,side*.27,.55,0);ball(shoulder,skin,0,0,0,.12,.11,.115);
  taper(shoulder,skin,.38,.104,.064);
  const elbow=joint(shoulder,0,-.38,0);ball(elbow,tendon,0,0,0,.067,.071,.07);
  taper(elbow,skin,.42,.07,.043);
  const hand=joint(elbow,0,-.43,0);ball(hand,skin,0,-.055,.01,.073,.11,.043);
  for(let f=0;f<4;f++){const finger=joint(hand,(f-1.5)*.034,-.10,0);finger.rotation.z=(f-1.5)*.12;taper(finger,tendon,.11,.016,.006);}
  const leg=joint(hips,side*.14,-.06,0);taper(leg,skin,.43,.12,.077);
  const knee=joint(leg,0,-.43,0);ball(knee,tendon,0,0,0,.081,.085,.08);taper(knee,skin,.44,.078,.047);
  const foot=joint(knee,0,-.44,0);ball(foot,skin,0,-.035,.08,.077,.06,.15);
  limbs.push({side,shoulder,elbow,leg,knee,foot});
 }
 const tails=[];
 for(let i=0;i<5;i++){const n=joint(spine,(i-2)*.10,.48,-.17);taper(n,tendon,.54+i%2*.13,.047,.008);tails.push(n);}
 root.userData.animate=(time,{crouch=0,intro=1}={})=>{
  const t=time*CHASE_GAIT_RATE,c=Math.max(0,Math.min(1,crouch));
  hips.position.y=(.98+Math.sin(t*2)*.045)*(1-.44*c);body.scale.y=1-.30*c;
  spine.rotation.x=.28+.56*c+(1-intro)*.45;spine.rotation.z=Math.sin(t)*.07;
  head.rotation.x=-.12-.30*c;head.rotation.z=Math.sin(t*.53)*.11;
  for(const {side,shoulder,elbow,leg,knee,foot} of limbs){
   const f=Math.sin(t)*side;
   shoulder.rotation.x=-f*.85-.21;shoulder.rotation.z=side*(.15+.08*Math.cos(t));
   elbow.rotation.x=-.60-Math.max(0,-f)*.85;
   leg.rotation.x=f*.80-.12-.32*c;
   knee.rotation.x=Math.max(0,f)*1.18+.16+.64*c;
   foot.rotation.x=-knee.rotation.x*.42;
  }
  tails.forEach((n,i)=>{n.rotation.x=.52+Math.sin(t*.8+i)*.26;n.rotation.z=Math.sin(t*.6+i)*.13;});
 };
 root.userData.animate(0);
 return root;
}
