import { routeAt, localToWorld } from './world-map.js';
// Local coordinates. Each barrier leaves a clear route at least 1.6 m wide.
export const CHASE_LAYOUTS = [
  [{x:-1.78,z:2.1,w:2.55,d:.58,h:1.32},{x:1.78,z:-2.1,w:2.55,d:.58,h:1.32}],
  [{x:0,z:1.5,w:2.1,d:.85,h:1.08},{x:-2.35,z:-2.4,w:1.35,d:.8,h:1.55}],
  [{x:0,z:2.1,w:1.65,d:.42,h:.38},{x:1.76,z:-1.3,w:2.55,d:.64,h:1.48}],
  [{x:1.76,z:2.7,w:2.55,d:.7,h:1.42},{x:-1.76,z:-.1,w:2.55,d:.6,h:1.18},{x:0,z:-3.2,w:1.6,d:.4,h:.34}],
  [{x:-1.75,z:2.4,w:2.5,d:.8,h:1.48},{x:1.75,z:-.8,w:2.5,d:.65,h:1.35},{x:0,z:-3.1,w:1.5,d:.42,h:.32}]
];
export function chaseLayout(number,start=30,bend=0){
 const layout=CHASE_LAYOUTS[number-start]??[];
 // Use the validated side-exit obstacle template for any selected bend.
 return bend&&layout.length?CHASE_LAYOUTS[2].map(o=>o.x===0?o:{...o,x:-Math.abs(o.x)}):layout;
}
// The cue is on the open side of the obstacle, or on both sides of a centre barrier.
export function chaseLanes(obstacle,bend=0){return obstacle.x===0?(bend?[1.65]:[-2.1,2.1]):[-Math.sign(obstacle.x)*1.65];}

// Short full-width underpasses alternate with the existing dodge lanes.
export function chaseLowPass(number){return number===31?{z:-.35,clearance:1.15,depth:.38}:number===33?{z:-1.55,clearance:1.15,depth:.38}:null;}

// Touching the front face does not mean the player has entered the barrier.
export function lowPassOverlap(box,at,radius=.25){
 return at.x+radius>box.minX+1e-5&&at.x-radius<box.maxX-1e-5&&at.z+radius>box.minZ+1e-5&&at.z-radius<box.maxZ-1e-5;
}

// Visual route follows open lanes and real thresholds. Catch timing remains longitudinal.
export function chaseVisualRoute(room,number,worldZ){
 if(room.bend||number<30||number>34){const at=routeAt(room,worldZ);return {x:at.x,z:at.z,yaw:Math.PI-at.yaw,crouch:0};}
 const z=worldZ-room.centre,mirror=room.renderMirror??room.mirror??1;
 const points=[{z:room.depth/2,x:room.entryX??0},...chaseLayout(number).flatMap(o=>{
  const x=chaseLanes(o)[0]*mirror,margin=o.d/2+.35;
  return [{z:o.z+margin,x},{z:o.z-margin,x}];
 }),{z:-room.depth/2,x:room.exitX??0}].sort((a,b)=>b.z-a.z);
 const {x,yaw}=interpolateChaseRoute(points,z);
 const low=chaseLowPass(number),crouch=low?Math.max(0,Math.min(1,1-(Math.abs(z-low.z)-.36)/.9)):0;
 return {x,z:Math.max(-room.depth/2,Math.min(room.depth/2,z)),yaw,crouch};
}

// The entity rises at its real starting position. Starting the running phase
// must not teleport it back by the length of the player's initial head start.
export function chaseIntroProgress(positions){
 const first=positions[29];
 return first.centre+first.depth/2+7;
}

export const CHASE_GAIT_RATE=10;
// At most one footfall per newly observed half-cycle; never replay missed steps.
export function chaseFootfall(previous,time){
 const count=Math.floor(Math.max(0,time)*CHASE_GAIT_RATE/Math.PI);
 return {count,side:previous!==null&&count>previous&&count-previous<=3?(count%2===0?-1:1):null};
}
export function chaseSource(positions,progress){
 const index=positions.findIndex(p=>progress>=p.centre-p.depth/2&&progress<=p.centre+p.depth/2);
 if(index<0)return null;
 const room=positions[index];return localToWorld(room,chaseVisualRoute(room,index+1,progress));
}

export function interpolateChaseRoute(points,z){
 let x=points[0].x,yaw=0;
 for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];if(z<=a.z&&z>=b.z){const u=(a.z-z)/(a.z-b.z),f=u*u*(3-2*u);x=a.x+(b.x-a.x)*f;yaw=Math.atan2((b.x-a.x)*6*u*(1-u),a.z-b.z);break;}if(z<b.z)x=b.x;}
 return {x,yaw};
}
