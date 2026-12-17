// View from the louver opening; keep the physical wardrobe opaque.
export function closetPeekPose(closet,yaw,pitch){
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const delta=Math.atan2(Math.sin(yaw-closet.yaw),Math.cos(yaw-closet.yaw));
 const heading=closet.yaw+clamp(delta,-.65,.65);
 const angle=clamp(pitch,-.24,.24);
 const x=closet.position.x+Math.sin(closet.yaw)*.10;
 const z=closet.position.z+Math.cos(closet.yaw)*.10;
 return {x,y:1.70,z,yaw:heading,pitch:angle,dx:Math.sin(heading)*Math.cos(angle),dy:-Math.sin(angle),dz:Math.cos(heading)*Math.cos(angle)};
}
