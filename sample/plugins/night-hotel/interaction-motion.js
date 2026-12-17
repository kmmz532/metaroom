// Hotel-specific animation parameters travel through the existing plugin hooks.
export const UNLOCK_CONTACT=.82;
// Seconds from the start of the gesture to the moment the action takes effect.
export const motionDelay=mode=>mode==='unlock'?UNLOCK_CONTACT:mode==='pickup'?.45:.27;
export function cleanReachMotion(params){
 if(!params||!['reach','pickup','unlock'].includes(params.mode))return null;
 if(params.mode!=='unlock')return {mode:params.mode,prop:''};
 if(!['K','P'].includes(params.prop)||!Array.isArray(params.normal)||params.normal.length!==3||!params.normal.every(Number.isFinite))return null;
 const length=Math.hypot(...params.normal);
 if(length<.95||length>1.05)return null;
 return {mode:'unlock',prop:params.prop,normal:params.normal.map(n=>n/length)};
}
const ease=n=>{const t=Math.max(0,Math.min(1,n));return t*t*(3-2*t);};
export const unlockInsertion=time=>.018*ease((time-.26)/.36);
export const unlockTwist=time=>Math.PI/2*ease((time/UNLOCK_CONTACT-.48)/.45);
export function reachTime(action,age){
 return Math.max(0,Math.min(1.1,(Number.isFinite(action?.t)?action.t:0)+Math.max(0,Number.isFinite(age)?age:0)));
}
