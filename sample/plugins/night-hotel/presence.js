import * as THREE from 'three';

// Original silhouettes, all facing local +Z. No additional dynamic lights.
export function createPresence(kind){
 const root=new THREE.Group(),body=new THREE.Group();root.add(body);
 const dark=new THREE.MeshStandardMaterial({color:0x17131c,roughness:.83});
 const cloth=new THREE.MeshStandardMaterial({color:0x352b37,roughness:.95});
 const mask=new THREE.MeshStandardMaterial({color:0xb2a394,roughness:.76});
 const black=new THREE.MeshBasicMaterial({color:0x09080b});
 const glow=new THREE.MeshBasicMaterial({color:kind==='echo'?0xbad9e5:kind==='hush'?0xb8c5a1:0xe7a27b});
 const sphere=new THREE.SphereGeometry(1,16,12),moving=[];
 const mesh=(p,g,m,x,y,z)=>{const n=new THREE.Mesh(g,m);n.position.set(x,y,z);p.add(n);return n;};
 const ball=(p,m,x,y,z,sx,sy,sz)=>{const n=mesh(p,sphere,m,x,y,z);n.scale.set(sx,sy,sz);return n;};
 const joint=(x,y,z)=>{const n=new THREE.Group();n.position.set(x,y,z);body.add(n);moving.push(n);return n;};
 const tail=(p,x,y,z,len,w)=>mesh(p,new THREE.CylinderGeometry(w,.008,len,8),cloth,x,y,z);
 const ring=(p,m,r,t,x,y,z)=>mesh(p,new THREE.TorusGeometry(r,t,6,24),m,x,y,z);
 if(kind==='rush'){
  ball(body,dark,0,0,-.12,.48,.39,.55);
  ball(body,mask,0,.1,.30,.37,.27,.18);
  for(const s of [-1,1]){
   ball(body,black,s*.14,.16,.449,.091,.054,.025).rotation.z=s*.24;
   ball(body,glow,s*.14,.16,.468,.044,.014,.012);
   ball(body,mask,s*.255,-.13,.33,.095,.15,.12).rotation.z=s*.32;
   tail(body,s*.33,.18,-.24,.55,.09).rotation.x=-1.18;
  }
  ball(body,black,0,-.08,.454,.17,.07,.025);
  for(let i=0;i<5;i++)ball(body,mask,(i-2)*.057,-.055,.474,.016,.038,.012);
  for(let i=0;i<5;i++){const n=joint((i-2)*.13,-.07,-.46);tail(n,0,-.1,-.33,.78,.07).rotation.x=Math.PI/2;}
 }else if(kind==='echo'){
  ball(body,dark,0,0,-.11,.26,.66,.27);
  for(const s of [-1,1]){
   ball(body,mask,s*.115,.17,.15,.115,.40,.14).rotation.z=s*.16;
   ball(body,black,s*.12,.29,.265,.063,.091,.022);
   ball(body,glow,s*.12,.29,.285,.022,.048,.009);
   tail(joint(s*.22,-.15,-.08),s*.1,-.21,0,.61,.06).rotation.z=s*.34;
  }
  ring(body,cloth,.47,.021,0,.09,-.12).scale.y=1.43;
  ring(body,glow,.49,.009,0,.09,-.24).scale.y=1.43;
  ball(body,black,0,-.15,.28,.043,.11,.014);
  for(const s of [-1,1])tail(body,s*.08,-.52,-.09,.63,.1).rotation.z=s*.17;
 }else{
  const hood=mesh(body,new THREE.LatheGeometry([[0,-.56],[.24,-.50],[.38,-.30],[.42,.02],[.39,.31],[.23,.50],[0,.57]].map(([x,y])=>new THREE.Vector2(x,y)),24),cloth,0,0,0);
  hood.scale.z=.79;
  ball(body,black,0,.03,.31,.27,.33,.10);
  ball(body,mask,0,-.09,.365,.17,.18,.075);
  ball(body,black,0,-.085,.435,.029,.115,.012);
  for(const s of [-1,1]){
   const ear=joint(s*.36,.13,.02);
   ball(ear,mask,s*.035,0,0,.18,.27,.13).rotation.z=s*.34;
   ball(ear,black,s*.04,.025,.11,.104,.172,.035);
   ring(ear,glow,.083,.013,s*.04,.025,.142).scale.y=1.45;
   tail(joint(s*.24,-.31,.10),0,-.20,.05,.48,.09).rotation.x=-.22;
  }
 }
 root.userData.animate=(time,{reduced=false,attack=0,returning=false}={})=>{
  const t=reduced?0:time,a=Math.max(0,Math.min(1,attack));
  body.rotation.z=Math.sin(t*(kind==='rush'?10:kind==='echo'?2.4:1.8))*(kind==='rush'?.065:.10);
  body.rotation.x=kind==='rush'?-.12-.12*a:kind==='hush'?.10*Math.sin(t*2.6):.04*Math.cos(t*3);
  body.position.y=Math.sin(t*(kind==='rush'?9:3))*.045;
  for(let i=0;i<moving.length;i++){
   const n=moving[i],s=Math.sin(t*(kind==='rush'?14:kind==='echo'?4:3)+i*1.3);
   n.rotation.y=s*(kind==='hush'?.32:.16)*(returning?-1:1);n.rotation.z=s*.17;
  }
 };
 root.userData.animate(0);return root;
}
