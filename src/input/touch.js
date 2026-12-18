// バーチャルスティック。vector は -1〜1 に正規化した傾き。
export function createJoystick(base, knob, { reach = 0.36, target = window } = {}) {
  const vector = { x: 0, y: 0 };
  let pointer = null;
  let sprint = false;
  function setSprint(active) {
    sprint = active;
    base.classList?.toggle('joystick-sprinting', active);
  }
  function update(clientX, clientY) {
    const rect = base.getBoundingClientRect();
    const maxR = rect.width * reach;
    if (!(maxR > 0)) { reset(); return; }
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
    pointer = null;
    setSprint(false);
    vector.x = 0;
    vector.y = 0;
    knob.style.transform = 'translate(0px, 0px)';
  }
  base.addEventListener('pointerdown', (e) => {
    if (pointer !== null || e.button !== 0) return;
    pointer = e.pointerId;
    base.setPointerCapture(e.pointerId);
    update(e.clientX, e.clientY);
  });
  base.addEventListener('pointermove', (e) => {
    if (e.pointerId === pointer) update(e.clientX, e.clientY);
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    base.addEventListener(event, (e) => {
      if (e.pointerId === pointer) reset();
    });
  }
  target.addEventListener('blur', reset);
  return { vector, reset, get sprint() { return sprint; } };
}

// 2本指のピンチ。onZoom には前回からの距離の比（開始距離 / 現在距離）を渡す。
export function createPinchZoom(element, onZoom, { onEnd, blocked = () => false } = {}) {
  let pair = null;
  let startDist = 0;
  const distance = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  function reset() {
    if (!pair) return;
    pair = null;
    startDist = 0;
    onEnd?.();
  }
  function sample(e, move = false) {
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
  element.addEventListener('touchstart', e => sample(e), { passive: true });
  element.addEventListener('touchmove', e => sample(e, true), { passive: true });
  element.addEventListener('touchend', e => sample(e), { passive: true });
  element.addEventListener('touchcancel', reset, { passive: true });
  return { isPinching: () => pair !== null, reset };
}
