// Segment/AABB test, independent of Three.js. A hit must be between camera and avatar.
export function occludesSegment(from,to,bounds){
  const at=segmentEntry(from,to,bounds);
  return at!==null&&at<.995;
}
// Fraction of the segment before it enters the box, or null when it misses.
function segmentEntry(from,to,bounds){
  let lo=0, hi=1;
  for(const axis of ['x','y','z']){
    const d=to[axis]-from[axis],min=bounds.min[axis],max=bounds.max[axis];
    if(Math.abs(d)<1e-8){if(from[axis]<min||from[axis]>max)return null;continue;}
    const a=(min-from[axis])/d,b=(max-from[axis])/d;
    lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
    if(lo>hi)return null;
  }
  return hi>=0?lo:null;
}
// Doors stay on screen. A closed one that blocks the view pulls the camera to the near
// side instead; only with no room left in front of it does the cutaway below apply.
const closedDoor=part=>part.door&&part.door.frame.visible&&Math.abs(part.door.pivot.rotation.y)<.6;
export function keepDoorsVisible(rooms,camera,head,clearance=.18,nearest=.7){
  let closest=1;
  for(const room of rooms)if(room?.group.visible)for(const part of room.cutaways)if(closedDoor(part)){
    const at=segmentEntry(head,camera,part.bounds);
    if(at!==null&&at>0)closest=Math.min(closest,at);
  }
  if(closest===1)return;
  const length=Math.hypot(camera.x-head.x,camera.y-head.y,camera.z-head.z);
  const distance=closest*length-clearance;
  if(distance<nearest)return;
  for(const axis of ['x','y','z'])camera[axis]=head[axis]+(camera[axis]-head[axis])*distance/length;
  // Close behind the avatar, rise to look over the shoulder instead of at its back.
  camera.y=Math.min(Math.max(camera.y,2.6),camera.y+Math.max(0,1.8-distance)*.42);
}
export function updateCutaway(rooms,camera,actor,height,enabled){
  const target={x:actor.x,y:actor.y+height*.72,z:actor.z};
  const lower={...target,y:actor.y+height*.32};
  const shoulder=Math.min(.22,height*.16);
  const dx=camera.x-actor.x,dz=camera.z-actor.z,length=Math.hypot(dx,dz)||1;
  const left={...target,x:target.x-dz/length*shoulder,z:target.z+dx/length*shoulder};
  const right={...target,x:target.x+dz/length*shoulder,z:target.z-dx/length*shoulder};
  for(const room of rooms){
    if(!room)continue;
    const active=enabled&&room.group.visible;
    if(room.roof)room.roof.visible=!(active&&camera.y>2.70);
    for(const part of room.cutaways){
      const cut=active&&!(part.door&&!closedDoor(part))&&[target,lower,left,right].some(point=>occludesSegment(camera,point,part.bounds));
      part.full.visible=!cut;
      if(part.low){part.low.visible=cut;if(part.low.scale)part.low.scale.y=height<.65?.24:1;}
    }
  }
}
