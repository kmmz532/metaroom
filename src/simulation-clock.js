// Non-rendering work must not depend on requestAnimationFrame. Browsers may
// still throttle/suspend timers; never replay a long suspended interval as a
// burst of physics or game events on resume.
export function simulationStep(previous,now){
 const elapsed=Math.max(0,(now-previous)/1000);
 const interrupted=!Number.isFinite(elapsed)||elapsed>2;
 return {dt:interrupted?0:Math.min(elapsed,1.1),elapsed:interrupted?0:elapsed,interrupted};
}

export function createSimulationClock(tick,{
 now=()=>performance.now(),hidden=()=>document.hidden,
 schedule=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id),
 onError=error=>console.error('Simulation tick failed',error)
}={}){
 let running=false,timer=null,previous=0,generation=0;
 function clear(){
  generation++;
  if(timer!==null)cancel(timer);
  timer=null;
 }
 function queue(){
  if(!running||timer!==null)return;
  const token=generation;
  timer=schedule(()=>{if(token===generation&&running)step();},hidden()?100:33);
 }
 function step(woke=false){
  timer=null;if(!running)return;
  const current=now(),sample=simulationStep(previous,current);previous=current;
  try{tick(sample.dt,{...sample,woke});}catch(error){onError(error);}finally{queue();}
 }
 return {
  start(){if(running)return;running=true;previous=now();queue();},
  stop(){running=false;clear();},
  // A visible page need not wait for an already throttled background timer.
  wake(){if(!running)return;clear();step(true);},
  get running(){return running;}
 };
}
