// 空中の表示面など、直接クリックできる物を狙っている間のカーソル。
// フック input:hover（書き換え）で、押せる物を持つプラグインに狙いの位置を渡し、結果で表示を変える。
//   'press': 押せる。照準を輪にし、マウスカーソルを指の形にする
//   'aim':   押せる物がある面の上。3人称でも照準を出す
//   'busy':  クリックはほかの操作（持っている物を投げるなど）に使われる。表示は変えない
// 位置は input:primary-start と同じ（ポインターロック中は画面の中央、それ以外はマウスの位置）。
// 狙えない間は位置に null を渡すので、強調の表示を消す。
export function createPointerHover({ canvas, hooks, crosshair, locked, enabled, firstPerson, body, listen }) {
  let mouse = null;
  let wasActive = false;
  const point = { x: 0, y: 0 };
  // タッチには狙うだけの状態がない
  const track = (e) => {
    mouse = e.pointerType === 'mouse' && e.target === canvas ? { x: e.clientX, y: e.clientY } : null;
  };
  listen(globalThis, 'pointermove', track, { passive: true });
  listen(globalThis, 'pointerdown', track, { passive: true });
  listen(document, 'pointerleave', () => { mouse = null; });

  function aim() {
    if (!enabled()) return null;
    if (locked()) return Object.assign(point, { x: 0, y: 0 });
    if (!mouse) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    point.x = ((mouse.x - rect.left) / rect.width) * 2 - 1;
    point.y = 1 - ((mouse.y - rect.top) / rect.height) * 2;
    return point;
  }

  function show(state, centered) {
    const press = state === 'press';
    canvas.classList?.toggle('pointer-press', press);
    if (!crosshair) return;
    crosshair.classList.toggle('press', press && centered);
    const display = centered && (firstPerson() || press || state === 'aim') ? 'block' : 'none';
    if (crosshair.style.display !== display) crosshair.style.display = display;
  }

  return {
    update() {
      const at = aim();
      let state = false;
      if (at || wasActive) state = hooks.applyFilters('input:hover', false, at, body);
      wasActive = Boolean(at);
      show(at ? state : false, locked());
    },
    dispose() {
      canvas.classList?.remove('pointer-press');
      crosshair?.remove();
    }
  };
}
