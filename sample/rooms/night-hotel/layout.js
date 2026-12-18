// Room-local dimensions shared by the room plan, models and regression tests.
export const CORRIDOR = Object.freeze({ width: 15.2, halfAisle: 1.9, depth: 6.4 });
export const SMALL_DESK_HEIGHT = 0.64;
export const LARGE_DESK = Object.freeze({ width: 2.12, depth: 1.48, clearance: 1.18 });
export const footprint = (x,z,w,d) => ({minX:x-w/2,maxX:x+w/2,minZ:z-d/2,maxZ:z+d/2});
export const overlaps = (a,b,g=0) => a.minX<b.maxX+g && a.maxX>b.minX-g && a.minZ<b.maxZ+g && a.maxZ>b.minZ-g;
export function closetSlots(plan, depth) {
  return (plan.layout==='corridor' ? [[-6.85,8.25,1],[6.85,8.25,-1],[-6.85,-4.55,1],[6.85,-4.55,-1]]
    : ['ballroom','finale'].includes(plan.layout) ? [[-4.65,6.15,1],[4.65,6.15,-1],[-4.65,-6.15,1],[4.65,-6.15,-1]]
    : plan.layout==='turn' ? [[-2.65,.65,1],[-2.65,3.45,1],[-2.65,-3.35,1]]
    : plan.layout==='maze' ? [[-2.65,3.7,1],[2.65,3.7,-1],[-2.65,-4.8,1]]
    : [[-2.65,0.65,1],[-2.65,depth/2-0.8,1],[2.65,-depth/2+0.85,-1]]).slice(0,plan.closets);
}
export const closetClearance=([x,z,s])=>footprint(x+s*0.55,z,2,1.65);
export function chooseSurface(width,depth,side,blocked) {
  for (const s of [side,-side]) for(const z of [depth/2-1.2,-depth/2+1.2,0,1.5,-1.5,...Array.from({length:Math.floor(depth/0.4)-3},(_,i)=>-depth/2+0.8+i*0.4)]) {
    const x=s*(width/2-0.66);
    const body=footprint(x,z,1.03,0.72);
    const approach=footprint(x-s*0.95,z,0.75,0.8);
    if(!blocked.some(b=>overlaps(body,b,0.12)||overlaps(approach,b,0.04))) return {x,z,targetX:x-s*0.95};
  }
  return null;
}
export function corridorFixtures() {
  return [1,0,-1].flatMap(row=>[0,-1,1].map(side=>({x:side*(CORRIDOR.width/2+CORRIDOR.halfAisle)/2,z:row*CORRIDOR.depth,range:side?6.4:7,strength:side?1.12:1})));
}
export function corridorFurniture(index,side,z) {
  return {x:side*(index===2?4.9:5.45),z:z-1.65};
}

// Keep dresser fronts accessible. A physical turn room has a side exit at
// z=-1.35, so the dresser belongs against the rear half of the right wall.
export function dresserPlacement(plan,depth,width,bend=0){
 const turn=plan.layout==='turn';
 return {x:turn&&!bend ? .02 : width/2-.65,z:turn?depth/2-2.1:plan.layout==='ballroom'?1.25:plan.tableZ};
}

// Alternate walls without closing the zigzag route or its end clearances.
export function mazePartitions(seed,width=6.4){
 const roll=Math.imul(seed>>>0,0x9e3779b1)>>>0;
 return [-1,1].map((side,i)=>{
  const length=[3.45,3.7,3.9][(roll>>>(i*8))%3];
  const z=(i?[-3.2,-3.5,-3.7]:[-.9,-1.1,-1.3])[(roll>>>(i*8+4))%3];
  return {x:side*(width-length)/2,z,length};
 });
}

// Optional furnishing never replaces mandatory key furniture or cover.
// Reserve the central route, the real ports, and every interaction approach.
const FURNISHINGS={
 reception:[['bench',.77,1.4,.58],['table',.77,.77,.69]],
 bedroom:[['table',.64,.64,.62]],
 gallery:[['bench',.77,1.45,.58],['table',.72,.72,.73]],
 library:[['table',.72,.78,.67]],
 storage:[['crate',.65,.70,.54]],
 turn:[['table',.72,.72,.73],['bench',.77,1.4,.58]]
};
export function furnishRoom({plan,width,depth,bend=0,exitX=0,blocked=[],number=0}){
 const options=FURNISHINGS[plan.layout];
 if(!options)return [];
 const used=[...blocked,footprint(0,0,1.6,depth),footprint(exitX,-depth/2+1.0,2.0,2.0)];
 if(bend)used.push(footprint(width/4,-1.35,width/2,2.05));
 const result=[];
 for(const [type,w,d,h] of options){
  const roll=Math.imul((plan.decorSeed??number)^Math.imul(result.length+1,0x85ebca6b),0x9e3779b1)>>>0;
  const preferred=roll&1?1:-1;
  const candidates=[0,1.2,-1.2,depth/2-1.65,-depth/2+1.65];
  const start=(roll>>>8)%candidates.length;
  const rows=candidates.map((_,i)=>candidates[(start+i)%candidates.length]);
  let spot=null;
  for(const side of [preferred,-preferred]){
   for(const z of rows){
    const x=side*(width/2-w/2-.21),bounds=footprint(x,z,w,d);
    if(bounds.minZ<-depth/2+.40||bounds.maxZ>depth/2-.40||used.some(b=>overlaps(b,bounds,.20)))continue;
    spot={type,x,z,w,d,h,bounds,side};break;
   }
   if(spot)break;
  }
  if(spot){result.push(spot);used.push(spot.bounds);}
 }
 return result;
}

// Coordinates before the room's render mirror is applied. Reserve all
// numbered door approaches, even false leaves, before placing optional props.
export function numberedDoorClearances(layout, mirror = layout.renderMirror ?? layout.mirror ?? 1) {
 const {width,depth,bend,exitX,decoyX,junction}=layout;
 const clearances=[];
 if(bend)clearances.push(footprint(width/2-.85,-1.35,1.7,2.0));
 else clearances.push(footprint(exitX*mirror,-depth/2+.85,1.8,1.7));
 if(decoyX!==null&&decoyX!==undefined)clearances.push(footprint(decoyX*mirror,-depth/2+1,1.8,2));
 if(junction)clearances.push(footprint(-width/2+.85,-1.35,1.7,2));
 return clearances;
}

// Place the release handle beside the exit, not immediately at the entrance.
// Coordinates are before the room mirror. Keep away from storage crates at x=-2.68.
export function serviceLeverPlacement(depth){
 return {x:-1.65,z:-depth/2+.17,targetZ:-depth/2+.90,yaw:0,
  clearance:footprint(-1.65,-depth/2+.85,1.1,1.3)};
}

// Cosmetic guest-room variation: never obstruct the door, key surface,
// wardrobe access or the path between them. Work in unmirrored room space.
export function guestAccessoryPlacement(seed,index,side,z,blocked=[]){
 if(index===2)return null; // keep the large desk's hiding area open
 const roll=(Math.imul((seed^(index+1))>>>0,0x9e3779b1)>>>0);
 const type=['crate','lamp','plant'][roll%3];
 const w=.64,d=.55,h=type==='crate'?.49:.58;
 const candidates=[[4,1.65],[4.35,2.20],[3.65,2.25],[4.55,1.45]];
 const used=[...blocked,footprint(side*2.85,z,1.8,1.6),
  footprint(side*4.65,z-.80,2.6,1.3)];
 for(let i=0;i<candidates.length;i++){
  const [cx,dz]=candidates[(i+(roll>>>8)%candidates.length)%candidates.length];
  const x=side*cx,at=z+dz,bounds=footprint(x,at,w,d);
  if(used.some(b=>overlaps(bounds,b,.22)))continue;
  return {type,x,z:at,w,d,h,bounds};
 }
 return null;
}
