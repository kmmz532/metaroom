// バーチャルスティック。vector は -1〜1 に正規化した傾き。
export function createJoystick(base, knob, { reach = 0.36, target = window } = {}) {
  const vector = { x: 0, y: 0 };
  let pointer = null;
  function update(clientX, clientY) {
    const rect = base.getBoundingClientRect();
    const maxR = rect.width * reach;
    let dx = clientX - (rect.left + rect.width / 2);
    let dy = clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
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
  return { vector, reset };
}

// 2本指のピンチ。onZoom には前回からの距離の比（開始距離 / 現在距離）を渡す。
export function createPinchZoom(element, onZoom, { onEnd } = {}) {
  let startDist = 0;
  const distance = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  element.addEventListener(
    'touchstart',
    (e) => {
      if (e.targetTouches.length === 2) startDist = distance(e.targetTouches);
    },
    { passive: true }
  );
  element.addEventListener(
    'touchmove',
    (e) => {
      if (e.targetTouches.length !== 2 || startDist <= 0) return;
      const d = distance(e.targetTouches);
      if (d <= 0) return;
      onZoom(startDist / d);
      startDist = d;
    },
    { passive: true }
  );
  for (const event of ['touchend', 'touchcancel']) {
    element.addEventListener(event, (e) => {
      if (e.targetTouches.length >= 2) return;
      startDist = 0;
      onEnd?.();
    });
  }
  return { isPinching: () => startDist > 0 };
}
