export const HOLD_REVEAL_MS = 300;
export const HOLD_COMPLETE_MS = 1000;
export function holdProgress(elapsed) {
  return Math.max(0, Math.min(1, (elapsed-HOLD_REVEAL_MS)/(HOLD_COMPLETE_MS-HOLD_REVEAL_MS)));
}

// Commit on release so the triggering pointer never leaks into the scene.
export function bindRadialHold(button, { onStart, onComplete }) {
  const meter = document.createElement('span');
  meter.className = 'radial-hold-meter';
  meter.hidden = true;
  meter.setAttribute('aria-hidden','true');
  button.append(meter);
  button.classList.add('has-hold');
  let pointer = null, started = 0, raf = 0, suppress = false;
  function cancel() {
    if (pointer !== null) suppress = true;
    pointer = null;
    cancelAnimationFrame(raf);
    meter.hidden = true;
    button.classList.remove('is-charging','is-charged');
    window.removeEventListener('blur', cancel);
  }
  function frame(now) {
    if (pointer === null) return;
    const elapsed = now-started, progress = holdProgress(elapsed);
    meter.hidden = elapsed < HOLD_REVEAL_MS;
    meter.style.setProperty('--hold-progress',String(progress));
    button.classList.toggle('is-charging',elapsed >= HOLD_REVEAL_MS);
    button.classList.toggle('is-charged',progress === 1);
    if (progress < 1) raf = requestAnimationFrame(frame);
  }
  button.addEventListener('pointerdown', e => {
    if (e.button !== 0 || pointer !== null) return;
    onStart?.(cancel);
    pointer = e.pointerId;
    suppress = false;
    started = performance.now();
    button.setPointerCapture(e.pointerId);
    window.addEventListener('blur', cancel);
    raf = requestAnimationFrame(frame);
  });
  button.addEventListener('pointermove', e => {
    if (e.pointerId !== pointer) return;
    const r = button.getBoundingClientRect();
    if (e.clientX < r.left-12 || e.clientX > r.right+12 || e.clientY < r.top-12 || e.clientY > r.bottom+12) cancel();
  });
  button.addEventListener('pointerup', e => {
    if (e.pointerId !== pointer) return;
    const elapsed = performance.now()-started;
    cancel();
    suppress = elapsed >= HOLD_REVEAL_MS;
    if (elapsed >= HOLD_COMPLETE_MS) onComplete();
  });
  for (const type of ['pointercancel','lostpointercapture']) button.addEventListener(type,e=>{if(e.pointerId===pointer)cancel();});
  button.addEventListener('contextmenu', e => { if(pointer!==null || suppress){ e.preventDefault(); e.stopPropagation(); } });
  return { consumeClick(e) { if(e.detail===0 && !suppress)return false; const value=suppress; suppress=false; return value; } };
}
