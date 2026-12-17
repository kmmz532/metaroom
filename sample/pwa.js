// Sample-only update lifecycle. A waiting worker is activated only by a user
// action; never clear IndexedDB, localStorage or caches owned by other apps.
export function startSamplePwa({onUpdate=()=>{},onError=console.warn}={}){
 if(!('serviceWorker' in navigator))return null;
 const service=navigator.serviceWorker;
 let registration,accepting=false,notified=null,lastCheck=0,pendingCheck=null;
 let controller=service.controller,changed=false,failedInstall=null;
 function announce(){
  if(registration?.waiting&&service.controller&&notified!==registration.waiting){
   notified=registration.waiting;onUpdate();
  }
 }
 function watch(worker){
  if(!worker)return;
  worker.addEventListener('statechange',()=>{
   if(worker.state==='installed'){failedInstall=null;announce();}
   if(worker.state==='redundant'&&registration?.installing!==worker&&!registration?.waiting){
    failedInstall=new Error('Sample PWA update could not be installed. The previous version is retained.');
    onError(failedInstall);
   }
  });
 }
 const ready=service.register('./sw.js?name=metaroom-sample',{updateViaCache:'none',scope:'./'}).then(reg=>{
  registration=reg;reg.addEventListener('updatefound',()=>watch(reg.installing));watch(reg.installing);announce();return reg;
 });
 ready.catch(onError);
 async function check(force=false){
  if(!force&&Date.now()-lastCheck<60000)return;
  if(pendingCheck)return pendingCheck;
  lastCheck=Date.now();failedInstall=null;
  pendingCheck=ready.then(reg=>reg.update()).then(()=>{announce();}).finally(()=>{pendingCheck=null;});
  return pendingCheck;
 }
 service.addEventListener('controllerchange',()=>{
  const next=service.controller;
  if(accepting){location.reload();return;}
  if(controller&&next&&controller!==next){changed=true;onUpdate();}
  controller=next;
 });
 const refreshCheck=()=>{if(document.visibilityState==='visible')check().catch(onError);};
 document.addEventListener('visibilitychange',refreshCheck);
 addEventListener('online',refreshCheck);
 let timer=null;
 function startTimer(){if(timer===null)timer=setInterval(refreshCheck,5*60*1000);}
 startTimer();
 addEventListener('pagehide',()=>{clearInterval(timer);timer=null;});
 addEventListener('pageshow',event=>{if(event.persisted){startTimer();refreshCheck();}});
 return {
  async update(){
   const reg=await ready;
   if(changed){location.reload();return 'activating';}
   if(!reg.waiting)await check(true);
   const installing=reg.installing;
   if(installing&&!['installed','activated','redundant'].includes(installing.state))await new Promise(resolve=>{
    const done=()=>{if(['installed','activated','redundant'].includes(installing.state)){installing.removeEventListener('statechange',done);resolve();}};
    installing.addEventListener('statechange',done);done();
   });
   if(changed){location.reload();return 'activating';}
   if(reg.waiting){accepting=true;reg.waiting.postMessage({type:'activate-update'});return 'activating';}
   if(installing?.state==='redundant'||failedInstall)throw failedInstall??new Error('Sample PWA update failed');
   return 'current';
  },
  get available(){return changed||Boolean(registration?.waiting);}
 };
}
