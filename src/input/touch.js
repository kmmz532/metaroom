// バーチャルスティック。vector は -1〜1 に正規化した傾き。
export function createJoystick(base, knob, { reach = 0.36, target = window, blocked = () => false } = {}) {
  const vector = { x: 0, y: 0 };
  let pointer = null;
  let pointerType = '';
  // Touch.identifier と PointerEvent.pointerId は別のID。2本目の指で解除しない。
  let touchId = null;
  let start = null;
  let sprint = false;
  const ownerDocument = base.ownerDocument ?? target.document;
  const listeners = [];
  const listen = (element, type, fn, options) => {
    element?.addEventListener(type, fn, options);
    if (element) listeners.push(() => element.removeEventListener(type, fn, options));
  };
  const active = () => pointer !== null || touchId !== null;
  const onBase = (node) => node === base || Boolean(node?.nodeType && base.contains?.(node));
  const matchesStart = (event) => start && Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 8;
  function available() {
    if (blocked() || ownerDocument?.hidden || base.isConnected === false) return false;
    if (base.checkVisibility) return base.checkVisibility({ visibilityProperty: true });
    return !base.getClientRects || base.getClientRects().length > 0;
  }
  function setSprint(active) {
    sprint = active;
    base.classList?.toggle('joystick-sprinting', active);
  }
  function update(clientX, clientY) {
    const rect = base.getBoundingClientRect();
    const maxR = rect.width * reach;
    if (!(maxR > 0) || !Number.isFinite(clientX) || !Number.isFinite(clientY) || blocked()) {
      reset();
      return;
    }
    let dx = clientX - (rect.left + rect.width / 2);
    let dy = clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    // 歩行の最大入力より外側で走る。境界付近の指の揺れで切り替わらないようにする。
    setSprint(dist >= rect.width * (sprint ? 0.40 : 0.48));
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    vector.x = dx / maxR;
    vector.y = dy / maxR;
  }
  function reset() {
    const id = pointer;
    pointer = null;
    pointerType = '';
    touchId = null;
    start = null;
    setSprint(false);
    vector.x = 0;
    vector.y = 0;
    knob.style.transform = 'translate(0px, 0px)';
    // Clear state first: releasing capture can dispatch lostpointercapture.
    try {
      if (id !== null && base.hasPointerCapture?.(id)) base.releasePointerCapture(id);
    } catch { /* The browser may already have ended this pointer. */ }
  }
  function sync() {
    if (active() && !available()) reset();
  }
  function recoverPrimary(e) {
    // A new primary contact of the same type proves the previous contact ended.
    if (pointer !== null && e.isPrimary && e.button === 0 && e.pointerType === pointerType) reset();
  }
  function beginPointer(e) {
    recoverPrimary(e);
    if (pointer !== null || e.button !== 0 || !available()) return;
    // touchstart can precede pointerdown. Associate only the originating finger.
    if (touchId !== null && (e.pointerType !== 'touch' || !matchesStart(e))) return;
    pointer = e.pointerId;
    pointerType = e.pointerType;
    start = { x: e.clientX, y: e.clientY };
    try {
      base.setPointerCapture?.(pointer);
    } catch { /* Global listeners also work when pointer capture is unavailable. */ }
    update(e.clientX, e.clientY);
  }
  function movePointer(e) {
    if (e.pointerId !== pointer) return;
    if (pointerType !== 'touch' && e.buttons === 0) reset();
    else update(e.clientX, e.clientY);
  }
  const endPointer = (e) => {
    if (pointer !== null && e.pointerId === pointer) reset();
  };
  listen(base, 'pointerdown', beginPointer);
  listen(base, 'pointermove', movePointer);
  listen(target, 'pointerdown', recoverPrimary, true);
  // Capture at the window so overlays cannot swallow the release; keep the
  // element listeners for a detached control or a non-window target.
  listen(target, 'pointermove', (e) => {
    if (!onBase(e.target)) movePointer(e);
  }, true);
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listen(target, event, endPointer, true);
    listen(base, event, endPointer);
  }

  // Native touch events are an independent release path if a mobile browser
  // loses the pointer sequence. They also support touch-only implementations.
  listen(base, 'touchstart', (e) => {
    if (touchId !== null || !available() || (pointer !== null && pointerType !== 'touch')) return;
    const changed = Array.from(e.changedTouches);
    const touch = pointer === null
      ? changed.find((item) => onBase(item.target))
      : changed.find((item) => onBase(item.target) && matchesStart(item));
    if (!touch) return;
    touchId = touch.identifier;
    start ??= { x: touch.clientX, y: touch.clientY };
    update(touch.clientX, touch.clientY);
  }, { passive: true });
  function observeTouches(e) {
    if (!active() || (pointer !== null && pointerType !== 'touch')) return;
    const touches = Array.from(e.touches);
    if (touchId === null) {
      // Even without a matching native identifier, no touch originating from
      // the stick means this pointer can no longer represent a held gesture.
      if (!touches.some((item) => onBase(item.target))) reset();
      return;
    }
    const touch = touches.find((item) => item.identifier === touchId);
    if (!touch || ((e.type === 'touchend' || e.type === 'touchcancel') &&
        Array.from(e.changedTouches).some((item) => item.identifier === touchId))) reset();
    else if (e.type === 'touchmove' && pointer === null) update(touch.clientX, touch.clientY);
  }
  for (const event of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
    listen(target, event, observeTouches, { capture: true, passive: true });
  }
  for (const event of ['blur', 'pagehide', 'orientationchange']) listen(target, event, reset);
  listen(ownerDocument, 'visibilitychange', () => {
    if (ownerDocument.hidden) reset();
  });
  return {
    vector, reset, sync, get sprint() { return sprint; },
    dispose() {
      reset();
      for (const remove of listeners.splice(0)) remove();
    }
  };
}

// 2本指のピンチ。onZoom には前回からの距離の比（開始距離 / 現在距離）を渡す。
export function createPinchZoom(element, onZoom, { onEnd, blocked = () => false } = {}) {
  let pair = null;
  let startDist = 0;
  let disposed = false;
  const listeners = [];
  const listen = (type, fn) => {
    element.addEventListener(type, fn, { passive: true });
    listeners.push(() => element.removeEventListener(type, fn, { passive: true }));
  };
  const distance = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  function reset() {
    if (!pair) return;
    pair = null;
    startDist = 0;
    onEnd?.();
  }
  function sample(e, move = false) {
    if (disposed) return;
    const touches = Array.from(e.targetTouches);
    if (blocked() || touches.length !== 2) { reset(); return; }
    const ids = touches.map(t => t.identifier).sort((a, b) => a - b);
    const d = distance(touches);
    if (!(d > 0) || !Number.isFinite(d)) { reset(); return; }
    if (!pair || pair[0] !== ids[0] || pair[1] !== ids[1]) {
      reset();
      pair = ids;
      startDist = d;
      return;
    }
    if (move && startDist > 0) onZoom(startDist / d);
    startDist = d;
  }
  listen('touchstart', e => sample(e));
  listen('touchmove', e => sample(e, true));
  listen('touchend', e => sample(e));
  listen('touchcancel', reset);
  return {
    isPinching: () => pair !== null,
    reset,
    dispose() {
      if (disposed) return false;
      disposed = true;
      reset();
      for (const remove of listeners.splice(0)) remove();
      return true;
    }
  };
}
