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
