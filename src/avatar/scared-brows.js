// Prefer the worried morph alone; a raised brow can cancel its shape.
export function scaredBrows({lift=1,has=()=>true}={}){
 const l=Math.max(0,Math.min(1,Number.isFinite(lift)?lift:0));
 if(has('browSad'))return {browSad:l};
 return has('browUp')?{browUp:l}:{};
}
