// An explicit exit may restore posture. Manual input, cancellation and timeouts never do.
export function assistProgress({manual,valid,expired,distance,tolerance,exit,clear}){
 if(manual||!valid||expired)return 'cancel';
 if(distance>=tolerance)return 'move';
 return exit&&clear?'stand':'finish';
}
export function chaseCrouchHint(t,{touch,key}){
 return t(touch?'hotel.chaseCrouchTouch':'hotel.chaseCrouchKey',{key});
}

// Test a whole segment against expanded colliders, allowing face contact.
export function clearApproach(from,to,boxes,radius=.25){
 for(const b of boxes){
  let lo=0,hi=1;
  for(const [axis,min,max] of [['x',b.minX,b.maxX],['z',b.minZ,b.maxZ]]){
   const start=from[axis],delta=to[axis]-start,lower=min-radius+1e-6,upper=max+radius-1e-6;
   if(Math.abs(delta)<1e-9){if(start<=lower||start>=upper){lo=1;hi=0;break;}continue;}
   const first=(lower-start)/delta,last=(upper-start)/delta;
   lo=Math.max(lo,Math.min(first,last));hi=Math.min(hi,Math.max(first,last));
   if(lo>=hi)break;
  }
  if(lo<hi)return false;
 }
 return true;
}
// Use the ordinary movement resolver for automatic approaches, not deliberate
// threshold crossing animations. Never change the actor during validation.
export function resolvedApproach(from,to,resolve){
 const dx=to.x-from.x,dz=to.z-from.z,steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.06));
 for(let i=1;i<=steps;i++){
  const x=from.x+dx*i/steps,z=from.z+dz*i/steps;
  const p={x,y:from.y??0,z};resolve(p);
  if(Math.abs(p.x-x)>1e-5||Math.abs(p.z-z)>1e-5)return false;
 }
 return true;
}
