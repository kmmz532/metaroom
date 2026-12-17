// Cosmetic randomness has its own stream; gameplay and pickup locations
// remain deterministic across clients and checkpoint reconstruction.
function sample(seed,salt,index){
 let n=(seed^Math.imul(salt+1,0x9e3779b9)^Math.imul(index+1,0x85ebca6b))>>>0;
 n=Math.imul(n^(n>>>16),0x21f0aaad);
 n=Math.imul(n^(n>>>15),0x735a2d97);
 return ((n^(n>>>15))>>>0)/4294967296;
}
export function surfacePose(seed,salt,zone,shape,heading=0,spread=.35){
 const yaw=heading+(sample(seed,salt,0)*2-1)*spread;
 const ca=Math.abs(Math.cos(yaw)),sa=Math.abs(Math.sin(yaw));
 const w=shape.w*ca+shape.d*sa,d=shape.w*sa+shape.d*ca;
 const margin=.012;
 const dx=Math.max(0,(zone.w-w)/2-margin),dz=Math.max(0,(zone.d-d)/2-margin);
 return {x:zone.x+(sample(seed,salt,1)*2-1)*dx,z:zone.z+(sample(seed,salt,2)*2-1)*dz,yaw,w,d};
}
export function dresserProps(seed){
 return {
  key:surfacePose(seed,0,{x:-.245,z:-.065,w:.44,d:.61},{w:.40,d:.15},Math.PI/2,.48),
  chest:surfacePose(seed,1,{x:.225,z:.12,w:.54,d:.49},{w:.49,d:.38},0,.06),
  loot:surfacePose(seed,2,{x:.225,z:.12,w:.54,d:.49},{w:.13,d:.30},0,.55),
  battery:surfacePose(seed,3,{x:.225,z:-.40,w:.54,d:.32},{w:.20,d:.12},0,.70),
  books:surfacePose(seed,4,{x:-.23,z:.425,w:.47,d:.32},{w:.27,d:.21},0,.27),
  plant:surfacePose(seed,5,{x:-.23,z:-.48,w:.47,d:.24},{w:.18,d:.18},0,.30)
 };
}
export function drawerPose(seed,index,kind){
 return surfacePose(seed,10+index*2+(kind==='key'?0:1),{x:.23,z:0,w:.39,d:.87},
  kind==='key'?{w:.40,d:.15}:{w:.13,d:.30},kind==='key'?Math.PI/2:0,.30);
}
export function looseKeyPose(seed,salt,w=1.03,d=.72){
 return surfacePose(seed,20+salt,{x:0,z:0,w:w-.12,d:d-.12},{w:.40,d:.15},Math.PI/2,.65);
}

// Guest rooms may hold both keys. Give each its own half of a clear strip,
// away from books on the shelf, loose papers and desk accessories.
export function guestKeyPose(seed,index,type,sideKey=false){
 const x=(sideKey?1:-1)*(index===2?.40:.25);
 const z=index===2?.43:type===0?-.18:type===2?.18:0;
 return surfacePose(seed,40+index*2+Number(sideKey),{x,z,w:index===2?.65:.45,d:type===2&&index!==2?.22:.25},{w:.40,d:.15},0,.12);
}
