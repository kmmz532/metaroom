// Cabinet front is local +X at .45m. Share the physical slat dimensions.
export const CLOSET_LOUVERS=Object.freeze({first:1.55,step:.075,count:5,thickness:.035});
export const CLOSET_PEEK=Object.freeze({forward:.25,lateral:.23,y:CLOSET_LOUVERS.first+1.5*CLOSET_LOUVERS.step,yaw:.42,pitch:.06});
export function closetPeekPose(closet,yaw,pitch){
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const delta=Math.atan2(Math.sin(yaw-closet.yaw),Math.cos(yaw-closet.yaw));
 const heading=closet.yaw+clamp(delta,-CLOSET_PEEK.yaw,CLOSET_PEEK.yaw);
 const angle=clamp(pitch,-CLOSET_PEEK.pitch,CLOSET_PEEK.pitch);
 const x=closet.position.x+Math.sin(closet.yaw)*CLOSET_PEEK.forward+Math.cos(closet.yaw)*CLOSET_PEEK.lateral;
 const z=closet.position.z+Math.cos(closet.yaw)*CLOSET_PEEK.forward-Math.sin(closet.yaw)*CLOSET_PEEK.lateral;
 return {x,y:CLOSET_PEEK.y,z,yaw:heading,pitch:angle,dx:Math.sin(heading)*Math.cos(angle),dy:-Math.sin(angle),dz:Math.cos(heading)*Math.cos(angle)};
}

// Preserve the selected view. Only first person peers through the slats.
export function closetCameraMode(hidden,mode){
 return !hidden?null:mode===1?'peek':'orbit';
}
// At close zoom, keep an orbit camera outside the opaque wardrobe.
export function outsideClosetCamera(closet,at){
 const dx=at.x-closet.position.x,dz=at.z-closet.position.z;
 const sin=Math.sin(closet.yaw),cos=Math.cos(closet.yaw);
 const forward=dx*sin+dz*cos,lateral=dx*cos-dz*sin;
 const halfForward=.64,halfLateral=.79;
 if(at.y>=2.43||Math.abs(forward)>=halfForward||Math.abs(lateral)>=halfLateral)return {x:at.x,y:at.y,z:at.z};
 const scale=1/Math.max(Math.abs(forward)/halfForward,Math.abs(lateral)/halfLateral,1e-8);
 const centered=Math.abs(forward)+Math.abs(lateral)<1e-6;
 const f=centered?halfForward:forward*scale,l=centered?0:lateral*scale;
 return {x:closet.position.x+f*sin+l*cos,y:at.y,z:closet.position.z+f*cos-l*sin};
}
