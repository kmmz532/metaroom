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
const doorAngle=part=>Math.abs(part.door.pivot.rotation.y);
const closedDoor=part=>part.door&&part.door.frame.visible&&doorAngle(part)<.6;
const smooth=(v,from,to)=>{const t=Math.min(1,Math.max(0,(v-from)/(to-from)));return t*t*(3-2*t);};
// Doors stay on screen. One that blocks the view pulls the camera to the near side instead,
// gradually as it closes; the camera never jumps. Only when the avatar stands so close that
// the camera cannot fit in front does the cutaway below apply.
export function createDoorCamera({clearance=.18,nearest=.75}={}){
  let pull=1,follow=null;
  return {
    // closing: a door about to shut behind the avatar; the camera follows through before it does.
    // Returns true while the camera is still moving to the near side.
    update(rooms,camera,head,dt,closing=null){
      const length=Math.hypot(camera.x-head.x,camera.y-head.y,camera.z-head.z);
      if(length<1e-6)return false;
      let target=1;
      follow=closing?.pivot??follow;
      for(const room of rooms)if(room?.group.visible)for(const part of room.cutaways)if(part.door?.frame.visible){
        const following=follow===part.door.pivot;
        let weight=1-smooth(doorAngle(part),.4,1.5);
        const at=weight>0||following?segmentEntry(head,camera,part.bounds):null;
        if(at===null)continue;
        if(following)weight=Math.max(weight,smooth(at*length,.9,1.8));
        if(following&&!closing&&doorAngle(part)<.05)follow=null;
        const near=Math.min(1,Math.max(at*length-clearance,nearest)/length);
        target=Math.min(target,1-(1-near)*weight);
      }
      pull+=(target-pull)*(1-Math.exp(-dt*(target<pull?10:5)));
      if(Math.abs(target-pull)<.001)pull=target;
      if(pull===1)return false;
      for(const axis of ['x','y','z'])camera[axis]=head[axis]+(camera[axis]-head[axis])*pull;
      // Close behind the avatar, look over the shoulder instead of at its back.
      camera.y+=Math.max(0,1.8-length*pull)*.35*Math.min(1,(1-pull)*2);
      return pull-target>.02;
    },
    reset(){pull=1;follow=null;}
  };
}
// 隠した部分は視点を変えると現れるため、シェーダーの準備（shader-readiness.js）に含める
const setShown=(object,shown)=>{
  object.visible=shown;
  if(!shown&&object.userData)object.userData.prepareHidden=true;
};
export function updateCutaway(rooms,camera,actor,height,enabled,keepDoors=false){
  const target={x:actor.x,y:actor.y+height*.72,z:actor.z};
  const lower={...target,y:actor.y+height*.32};
  const shoulder=Math.min(.22,height*.16);
  const dx=camera.x-actor.x,dz=camera.z-actor.z,length=Math.hypot(dx,dz)||1;
  const left={...target,x:target.x-dz/length*shoulder,z:target.z+dx/length*shoulder};
  const right={...target,x:target.x+dz/length*shoulder,z:target.z-dx/length*shoulder};
  for(const room of rooms){
    if(!room)continue;
    const active=enabled&&room.group.visible;
    if(room.roof)setShown(room.roof,!(active&&camera.y>2.70));
    for(const part of room.cutaways){
      const cut=active&&!(part.door&&(keepDoors||!closedDoor(part)))&&[target,lower,left,right].some(point=>occludesSegment(camera,point,part.bounds));
      setShown(part.full,!cut);
      if(part.low){setShown(part.low,cut);if(part.low.scale)part.low.scale.y=height<.65?.24:1;}
    }
  }
}

// Furniture is never cut away. If the orbit camera itself enters a solid
// surface, move only the camera to the nearest free face of that surface.
export function keepCameraOutsideFurniture(rooms,camera,clearance=.08){
 let moved=false;
 for(const room of rooms){
  if(!room?.group.visible)continue;
  for(const b of room.cameraObstacles??[]){
   const min={x:b.minX-clearance,y:b.minY-clearance,z:b.minZ-clearance},max={x:b.maxX+clearance,y:b.maxY+clearance,z:b.maxZ+clearance};
   if(['x','y','z'].some(a=>camera[a]<=min[a]||camera[a]>=max[a]))continue;
   let axis='y',value=max.y,dist=max.y-camera.y;
   for(const a of ['x','y','z'])for(const v of [min[a],max[a]])if(Math.abs(camera[a]-v)<dist){axis=a;value=v;dist=Math.abs(camera[a]-v);}
   camera[axis]=value;moved=true;
  }
 }
 return moved;
}
