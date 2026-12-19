// A single timeline drives the creature, blackout, title and result gate.
// No timers survive a retry, disconnect, or plugin disposal.
export function failureFrame(seconds,reducedMotion=false){
 const time=Math.max(0,Number.isFinite(seconds)?seconds:0);
 const clamp=n=>Math.max(0,Math.min(1,n));
 const smooth=n=>{const x=clamp(n);return x*x*(3-2*x);};
 if(reducedMotion){
  const ready=time>=1.8;
  return {stage:ready?'result':time>=.7?'title':time>=.35?'hold':'attack',darkness:time>=.35?1:0,title:!ready&&time>=.7?1:0,attack:time<.35,ready};
 }
 const ready=time>=3.4;
 const stage=ready?'result':time>=2.2?'title':time>=1.55?'hold':time>=.85?'fade':'attack';
 return {stage,darkness:smooth((time-.85)/.7),title:ready?0:smooth((time-2.2)/.38),attack:time<1.55,ready};
}

export function renderFailureFrame(hud, curtain, frame) {
 if (!frame) { curtain.hidden = true; delete hud.dataset.ending; return; }
 curtain.hidden = false;
 if (hud.dataset.ending !== frame.stage) hud.dataset.ending = frame.stage;
 curtain.style.setProperty('--darkness', String(frame.darkness));
 curtain.style.setProperty('--ending-title', String(frame.title));
}
