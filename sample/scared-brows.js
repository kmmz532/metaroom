// Fear favors raised inner brows (worried) rather than a uniformly raised brow.
export function scaredBrows({worry=.75, lift=.9, has=()=>true}={}){
 const clamp=n=>Math.max(0,Math.min(1,Number.isFinite(n)?n:0));
 const w=clamp(worry),l=clamp(lift);
 if(has('browSad'))return has('browUp')?{browSad:l*w,browUp:l*(1-w)}:{browSad:l};
 return has('browUp')?{browUp:l}:{};
}
