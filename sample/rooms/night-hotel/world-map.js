// Spatial placement is independent of the unfolded progress coordinate.
export const HOTEL_X=40;
export const BEND_Z=-1.35;
const EPS=1e-6;
function rotate(x,z,q){
 switch((q%4+4)%4){case 1:return {x:z,z:-x};case 2:return {x:-x,z:-z};case 3:return {x:-z,z:x};default:return {x,z};}
}
export function localToWorld(p,at){
 const v=rotate(at.x,at.z,p.quarter??0),c=p.world??{x:HOTEL_X,z:p.centre};
 return {x:c.x+v.x,z:c.z+v.z};
}
export function worldToLocal(p,at){
 const c=p.world??{x:HOTEL_X,z:p.centre};
 return rotate(at.x-c.x,at.z-c.z,-(p.quarter??0));
}
export function canonicalPoint(p,at){return localToWorld(p,{x:at.x-HOTEL_X,z:at.z-p.centre});}
export function canonicalBounds(p,b){
 const a=canonicalPoint(p,{x:b.minX,z:b.minZ}),c=canonicalPoint(p,{x:b.maxX,z:b.maxZ});
 return {...b,minX:Math.min(a.x,c.x),maxX:Math.max(a.x,c.x),minZ:Math.min(a.z,c.z),maxZ:Math.max(a.z,c.z)};
}
export function roomBounds(p){return canonicalBounds(p,{minX:HOTEL_X-p.width/2,maxX:HOTEL_X+p.width/2,minZ:p.centre-p.depth/2,maxZ:p.centre+p.depth/2});}
export const contains=(b,at,pad=0)=>Boolean(at&&at.x>=b.minX-pad&&at.x<=b.maxX+pad&&at.z>=b.minZ-pad&&at.z<=b.maxZ+pad);
export const entryLocal=p=>({x:p.entryX,z:p.depth/2});
export const exitLocal=p=>p.bend?{x:p.bend*p.width/2,z:BEND_Z}:{x:p.exitX,z:-p.depth/2};
function intersects(a,b,pad=0){return a.minX<b.maxX+pad-EPS&&a.maxX>b.minX-pad+EPS&&a.minZ<b.maxZ+pad-EPS&&a.maxZ>b.minZ-pad+EPS;}
// Incoming doors stay centered in their own room; the world origin absorbs
// the preceding room's lateral offset. This avoids corridor partition walls.
// Search the small set of bend combinations. Reject overlaps before any
// geometry is built. Prefer more bends, then the seed's existing mirror choices.
export function placeRoomChain(canonical,{origin={x:HOTEL_X,z:4.5}}={}){
 const turns=canonical.filter(p=>p.turn||p.chaseTurn);
 const chaseIndex=turns.findIndex(p=>p.chaseTurn);
 // Visit only the ranked combinations that are still possible. This keeps
 // the previous chase-first, most-bends-first and seed-mirror tie order.
 const deadPrefixes=new Set();
 function* choices(prefix,remaining,chaseRequired){
  const i=prefix.length;
  if(remaining<0||remaining>turns.length-i||deadPrefixes.has(prefix.join()))return;
  if(i===turns.length){yield prefix;return;}
  const turn=turns[i];
  for(const side of [turn.mirror,-turn.mirror,0]){
   if(i===chaseIndex&&Boolean(side)!==chaseRequired)continue;
   yield* choices([...prefix,side],remaining-Number(Boolean(side)),chaseRequired);
  }
 }
 function* ranked(){
  for(const chaseRequired of chaseIndex<0?[false]:[true,false]){
   for(let count=turns.length;count>=0;count--)yield* choices([],count,chaseRequired);
  }
 }
 for(const choice of ranked()){
  const placed=[],bounds=[];let q=0,turnIndex=0,anchor={...origin},valid=true;
  for(const p of canonical){
   const bend=p.turn||p.chaseTurn?choice[turnIndex++]:0;
   const entry=rotate(p.entryX,p.depth/2,q);
   const room={...p,bend,decoyX:(p.chaseTurn||p.junction)&&bend?0:p.decoyX, junction:Boolean(p.junction&&bend),renderMirror:bend||p.mirror,quarter:q,world:{x:anchor.x-entry.x,z:anchor.z-entry.z}};
   const b=roomBounds(room);
   if(bounds.some((other,i)=>intersects(other,b,i===bounds.length-1?0:.18))){deadPrefixes.add(choice.slice(0,turnIndex).join());valid=false;break;}
   placed.push(room);bounds.push(b);
   anchor=localToWorld(room,exitLocal(room));q-=bend;
  }
  if(valid)return placed;
 }
 throw new Error('No non-overlapping room chain');
}
function route(p){
 const a=entryLocal(p),b=exitLocal(p);
 if(p.chaseTurn&&p.bend)return [a,{x:1.65*p.bend,z:3.25},{x:1.65*p.bend,z:BEND_Z},b];
 return p.bend?[a,{x:a.x,z:BEND_Z},b]:[a,b];
}
export function routeAt(p,z){
 const fraction=Math.max(0,Math.min(1,(p.centre+p.depth/2-z)/p.depth));
 if(!p.bend)return {x:p.entryX+(p.exitX-p.entryX)*fraction,z:Math.max(-p.depth/2,Math.min(p.depth/2,z-p.centre)),yaw:Math.PI};
 const points=route(p);
 const lengths=points.slice(1).map((b,i)=>Math.hypot(b.x-points[i].x,b.z-points[i].z));
 let remaining=fraction*lengths.reduce((a,b)=>a+b,0);
 for(let i=0;i<lengths.length;i++){
  const a=points[i],b=points[i+1],length=lengths[i];
  if(remaining<=length||i===lengths.length-1){const t=Math.min(1,remaining/length);return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,yaw:Math.atan2(b.x-a.x,b.z-a.z)};}
  remaining-=length;
 }
 return {...exitLocal(p),yaw:p.bend*Math.PI/2};
}
// Project a world position onto the bent centreline only for bent rooms.
// Ordinary rooms retain the old longitudinal progress semantics.
export function progressZ(p,at){
 const v=worldToLocal(p,at);
 if(!p.bend)return p.centre+v.z;
 const points=route(p);let best=Infinity,along=0,total=0;
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
  const t=Math.max(0,Math.min(1,((v.x-a.x)*dx+(v.z-a.z)*dz)/(len*len)));
  const dist=Math.hypot(v.x-a.x-t*dx,v.z-a.z-t*dz);
  if(dist<best){best=dist;along=total+t*len;}total+=len;
 }
 return p.centre+p.depth/2-p.depth*along/total;
}
// Perimeter strips keep players inside the union of active rooms rather than
// filling the entire bounding rectangle. Only connected thresholds are open.
export function perimeter(p,{rearOpen=false,exitOpen=false}={}){
 const boxes=[],w=p.width/2,d=p.depth/2,entry=entryLocal(p),exit=exitLocal(p);
 const wall=(axis,fixed,min,max,opening)=>{
  const spans=opening===null?[[min,max]]:[[min,opening-.58],[opening+.58,max]];
  for(const [a,b] of spans)if(b>a){
   const box=axis==='x'?{minX:a,maxX:b,minZ:fixed-.1,maxZ:fixed+.1}:{minX:fixed-.1,maxX:fixed+.1,minZ:a,maxZ:b};
   boxes.push(canonicalBounds(p,{minX:box.minX+HOTEL_X,maxX:box.maxX+HOTEL_X,minZ:box.minZ+p.centre,maxZ:box.maxZ+p.centre}));
  }
 };
 wall('x',d,-w,w,rearOpen?entry.x:null);
 wall('x',-d,-w,w,exitOpen&&!p.bend?exit.x:null);
 for(const side of [-1,1])wall('z',side*w,-d,d,exitOpen&&p.bend===side?exit.z:null);
 return boxes;
}

// Reaching a lateral exit must be tested against the actual wall normal,
// not the original negative-Z threshold.
export function atExitApproach(room,at){
 const p=worldToLocal(room,at),exit=exitLocal(room);
 return room.bend?room.bend*(p.x-exit.x)>=-1.35&&room.bend*(p.x-exit.x)<=.1&&Math.abs(p.z-exit.z)<.72:
 p.z<=exit.z+1.35&&p.z>=exit.z-.1&&Math.abs(p.x-exit.x)<.85;
}
