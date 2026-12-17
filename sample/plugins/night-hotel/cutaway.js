// Segment/AABB test, independent of Three.js. A hit must be between camera and avatar.
export function occludesSegment(from,to,bounds){
  let lo=0, hi=1;
  for(const axis of ['x','y','z']){
    const d=to[axis]-from[axis],min=bounds.min[axis],max=bounds.max[axis];
    if(Math.abs(d)<1e-8){if(from[axis]<min||from[axis]>max)return false;continue;}
    const a=(min-from[axis])/d,b=(max-from[axis])/d;
    lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
    if(lo>hi)return false;
  }
  return hi>=0 && lo<.995;
}
export function updateCutaway(rooms,camera,actor,height,enabled){
  const target={x:actor.x,y:actor.y+height*.72,z:actor.z};
  const lower={...target,y:actor.y+height*.32};
  for(const room of rooms){
    if(!room)continue;
    const active=enabled&&room.group.visible;
    if(room.roof)room.roof.visible=!(active&&camera.y>2.70);
    for(const part of room.cutaways){
      const cut=active&&(occludesSegment(camera,target,part.bounds)||occludesSegment(camera,lower,part.bounds));
      part.full.visible=!cut;
      if(part.low)part.low.visible=cut;
    }
  }
}
