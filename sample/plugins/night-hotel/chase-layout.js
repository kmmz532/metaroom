// Local coordinates. Each barrier leaves a clear route at least 1.6 m wide.
export const CHASE_LAYOUTS = [
  [{x:-1.78,z:2.1,w:2.55,d:.58,h:1.32},{x:1.78,z:-2.1,w:2.55,d:.58,h:1.32}],
  [{x:0,z:1.5,w:2.1,d:.85,h:1.08},{x:-2.35,z:-2.4,w:1.35,d:.8,h:1.55}],
  [{x:0,z:2.1,w:1.65,d:.42,h:.38},{x:1.76,z:-1.3,w:2.55,d:.64,h:1.48}],
  [{x:1.76,z:2.7,w:2.55,d:.7,h:1.42},{x:-1.76,z:-.1,w:2.55,d:.6,h:1.18},{x:0,z:-3.2,w:1.6,d:.4,h:.34}],
  [{x:-1.75,z:2.4,w:2.5,d:.8,h:1.48},{x:1.75,z:-.8,w:2.5,d:.65,h:1.35},{x:0,z:-3.1,w:1.5,d:.42,h:.32}]
];
export function chaseLayout(number,start=30){return CHASE_LAYOUTS[number-start]??[];}
// The cue is on the open side of the obstacle, or on both sides of a centre barrier.
export function chaseLanes(obstacle){return obstacle.x===0?[-2.1,2.1]:[-Math.sign(obstacle.x)*1.65];}

// Short full-width underpasses alternate with the existing dodge lanes.
export function chaseLowPass(number){return number===31?{z:-.35,clearance:1.15,depth:.38}:number===33?{z:-1.55,clearance:1.15,depth:.38}:null;}

// Touching the front face does not mean the player has entered the barrier.
export function lowPassOverlap(box,at,radius=.25){
 return at.x+radius>box.minX+1e-5&&at.x-radius<box.maxX-1e-5&&at.z+radius>box.minZ+1e-5&&at.z-radius<box.maxZ-1e-5;
}
