// A hidden host can be throttled even while its reliable data channel is open.
// Keep established runs intact and request a fresh snapshot at a bounded rate.
export function createHostWatch(){
 let silence=0,retry=0;
 return {
  reset(){silence=retry=0;},
  get delayed(){return silence>=3;},
  tick(dt,{connected,established,woke=false}){
   const step=Number.isFinite(dt)?Math.max(0,dt):0;
   silence+=step;retry+=step;
   if(!connected&&silence>=8)return 'leave';
   if(!established&&silence>=15)return 'leave';
   if(connected&&established&&(woke||silence>=3)&& (retry>=3||woke)){
    retry=0;return 'sync';
   }
   return null;
  }
 };
}
