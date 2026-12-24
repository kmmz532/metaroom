// A hidden host can be throttled even while its reliable data channel is open.
// Keep established runs intact, and only tell the visitor that the host is late.
export function createHostWatch(){
 let silence=0;
 return {
  reset(){silence=0;},
  get delayed(){return silence>=3;},
  // Returns 'leave' when the host is gone or never answered.
  tick(dt,{connected,established}){
   silence+=Number.isFinite(dt)?Math.max(0,dt):0;
   return !connected&&silence>=8||!established&&silence>=15?'leave':null;
  }
 };
}
