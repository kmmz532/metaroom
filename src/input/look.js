// 視点の操作。マウスでクリックするとポインターロックし、タッチや対応しない端末ではドラッグで視点を動かす。
// 感度と上下反転は設定として保存する（look-sensitivity・invert-look-y）
//
//   const look = createLookInput({ canvas, rotate(dx, dy), sensitivity, blocked(), isPinching(), onClick(e), onAltClick(e), onLockChange(locked) })
//     rotate(dx, dy): 視点を回す量（ラジアン。dx は左右、dy は上下）
//     sensitivity: 感度の倍率（0.2〜3、既定 1）。保存済みのユーザー設定があればそちらが優先される
//     blocked(): 視点を動かさない間（メニューやダイアログを開いている間）は true
//     onClick(e): 動かさずにクリックしたとき（マウスのみ）
//   look.state: { sensitivity, invertY } / look.setSensitivity(v) / look.toggleInvertY() / look.requestLock() / look.cancel()
import { loadPref, savePref } from '../prefs.js';

const SENSITIVITY_LOCKED = 0.003; // ポインターロック中（1 px あたりのラジアン）
const SENSITIVITY_DRAG = 0.0055; // マウスドラッグ中
// タッチは指の移動範囲が画面幅までしかない。マウスドラッグと同じだと
// 画面幅いっぱいのスワイプ（約390px）で約123°しか回らず渋いので高くする
// （0.0085 なら同じスワイプで約190°、半分のスワイプで約95°）
const SENSITIVITY_TOUCH = 0.0085;
const CLICK_DISTANCE = 5;
export const LOOK_SENSITIVITY_RANGE = { min: 0.2, max: 3 };
const validSensitivity = (v) =>
  Number.isFinite(v) && v >= LOOK_SENSITIVITY_RANGE.min && v <= LOOK_SENSITIVITY_RANGE.max;

export function createLookInput({
  canvas,
  rotate,
  sensitivity,
  blocked = () => false,
  isPinching = () => false,
  onClick = () => {},
  onAltClick = null,
  onPrimaryStart = () => false,
  onPrimaryEnd = () => {},
  onLockChange = () => {}
}) {
  if (sensitivity !== undefined && !validSensitivity(sensitivity))
    throw new Error(
      `look: sensitivity must be between ${LOOK_SENSITIVITY_RANGE.min} and ${LOOK_SENSITIVITY_RANGE.max}, got ${sensitivity}`
    );
  const listeners = [];
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    listeners.push(() => target.removeEventListener(type, handler, options));
  };
  const state = {
    // sensitivity オプションは「ユーザーがまだ設定していないときの既定値」。
    // 設定画面で変えた保存値があればそちらを優先し、開発者指定で上書きしない
    sensitivity: loadPref('look-sensitivity', sensitivity ?? 1, validSensitivity, { share: 'look-sensitivity' }),
    invertY: loadPref('invert-look-y', false, undefined, { share: 'invert-look-y' })
  };
  // iPad などはポインターロックが使いにくいため、ドラッグで動かす
  const prefersDrag = navigator.maxTouchPoints > 1 && /iPad|Mac/i.test(navigator.platform);
  let pointer = null;
  let pointerType = '';
  let primary = false;
  // CSS（#canvas-container の touch-action: none）が無い置き方でも、
  // ブラウザのスクロール／ジェスチャー判定にスワイプを横取りされて
  // pointercancel で止まらないよう、キャンバス自体に付ける
  const previousTouchAction = canvas.style?.touchAction;
  if (canvas.style) canvas.style.touchAction = 'none';
  let disposed = false;
  function endPrimary() {
    if (!primary) return;
    primary = false;
    onPrimaryEnd();
  }
  let last = { x: 0, y: 0 };
  let down = { x: 0, y: 0 };
  let cursorHidden = false;
  const turn = (dx, dy, base) => {
    const scale = base * state.sensitivity;
    rotate(dx * scale, (state.invertY ? -dy : dy) * scale);
  };
  function hideCursor(hidden) {
    cursorHidden = hidden;
    document.body.classList.toggle('look-cursor-hidden', hidden);
  }
  async function requestLock() {
    if (disposed) return;
    if (prefersDrag || !canvas.requestPointerLock) return hideCursor(true);
    try {
      await canvas.requestPointerLock();
    } catch {
      hideCursor(true);
    }
    if (disposed && locked()) document.exitPointerLock();
  }
  const locked = () => document.pointerLockElement === canvas;
  listen(document, 'pointerlockerror', () => hideCursor(true));
  listen(canvas, 'pointerdown', (e) => {
    if (blocked() || e.button !== 0) return;
    // 同じ種類の新しい主ポインターが来た＝前の接触は終わっている。
    // pointerup を取りこぼして pointer が残ると、次のスワイプが
    // まるごと無視されて「連続で回すと止まる」になるので、ここで回復する
    if (pointer !== null && e.isPrimary && e.pointerType === pointerType) {
      endPrimary();
      pointer = null;
    }
    if (pointer !== null) return;
    pointer = e.pointerId;
    pointerType = e.pointerType;
    last = { x: e.clientX, y: e.clientY };
    down = { ...last };
    primary = !e.altKey && onPrimaryStart(e) === true;
    if (!locked()) {
      try { canvas.setPointerCapture(e.pointerId); }
      catch { /* Capture is optional; global pointer listeners still track the gesture. */ }
    }
  });
  const onPointerUp = (e) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    if (primary) { endPrimary(); return; }
    if (blocked()) return;
    // onAltClick が false を返したときは、ふつうのクリックとして扱う
    if (onAltClick && e.altKey && onAltClick(e) !== false) return;
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_DISTANCE) return;
    if (!locked()) void requestLock();
    onClick(e);
  };
  listen(canvas, 'pointerup', onPointerUp);
  // キャプチャが外れる等で canvas に pointerup が届かなくても解放する
  listen(globalThis, 'pointerup', onPointerUp);
  listen(document, 'pointerlockchange', () => {
    if (locked() && blocked()) document.exitPointerLock();
    endPrimary();
    pointer = null;
    hideCursor(false);
    onLockChange(locked() && !blocked());
  });
  listen(globalThis, 'pointermove', (e) => {
    if (blocked()) {
      endPrimary();
      pointer = null;
      if (cursorHidden) hideCursor(false);
      return;
    }
    if (locked() && e.pointerType === 'mouse') return turn(e.movementX, e.movementY, SENSITIVITY_LOCKED);
    if (pointer !== e.pointerId) return;
    if (e.pointerType !== 'touch' && e.buttons === 0) {
      // 離したのに pointerup を取りこぼした状態。残すと次のドラッグが死ぬ
      endPrimary();
      pointer = null;
      return;
    }
    if (isPinching()) {
      // ピンチ中は回さないが位置だけ追う（終わった直後に視点が跳ばない）
      last = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.pointerType === 'mouse' && prefersDrag) hideCursor(true);
    turn(e.clientX - last.x, e.clientY - last.y, e.pointerType === 'touch' ? SENSITIVITY_TOUCH : SENSITIVITY_DRAG);
    last = { x: e.clientX, y: e.clientY };
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    const onCancel = (e) => {
      if (e.pointerId === pointer) { endPrimary(); pointer = null; }
    };
    listen(canvas, type, onCancel);
    listen(globalThis, type, onCancel);
  }
  listen(globalThis, 'blur', () => {
    endPrimary();
    pointer = null;
    hideCursor(false);
  });
  return {
    state,
    locked,
    prefersDrag,
    requestLock,
    hideCursor,
    // ピンチの終わりなど、ドラッグをやめさせるとき
    cancel: () => { endPrimary(); pointer = null; },
    dispose() {
      if (disposed) return false;
      disposed = true;
      const id = pointer;
      endPrimary();
      pointer = null;
      if (id !== null) {
        try { if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id); } catch { /* Pointer already ended. */ }
      }
      if (locked()) document.exitPointerLock();
      if (canvas.style) canvas.style.touchAction = previousTouchAction ?? '';
      hideCursor(false);
      for (const remove of listeners.splice(0).reverse()) remove();
      return true;
    },
    setSensitivity(value) {
      if (!validSensitivity(value))
        throw new Error(
          `look: sensitivity must be between ${LOOK_SENSITIVITY_RANGE.min} and ${LOOK_SENSITIVITY_RANGE.max}, got ${value}`
        );
      state.sensitivity = value;
      savePref('look-sensitivity', value);
    },
    toggleInvertY() {
      state.invertY = !state.invertY;
      savePref('invert-look-y', state.invertY);
    }
  };
}

// タッチ用の操作（スティックなど）は、最後に使った入力がタッチのときだけ出す（body に touch-ui クラスを付ける）。
// 設定で常に表示（on）・表示しない（off）にも固定できる（touch-ui）
export const TOUCH_UI_MODES = ['auto', 'on', 'off'];
export function createTouchUi() {
  const hasTouch = navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches;
  document.body.classList.toggle('has-touch', hasTouch);
  const listeners = [];
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    listeners.push(() => target.removeEventListener(type, handler, options));
  };
  const state = { mode: loadPref('touch-ui', 'auto', (v) => TOUCH_UI_MODES.includes(v), { share: 'touch-ui' }), lastTouch: hasTouch };
  const update = () =>
    document.body.classList.toggle('touch-ui', state.mode === 'on' || (state.mode === 'auto' && state.lastTouch));
  update();
  listen(globalThis, 'keydown', (e) => {
    if (!e.isTrusted || !state.lastTouch || e.isComposing || e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
    state.lastTouch = false;
    update();
  });
  listen(globalThis,
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch' && e.pointerType !== 'mouse') return;
      const next = e.pointerType === 'touch';
      if (state.lastTouch === next) return;
      state.lastTouch = next;
      update();
    },
    true
  );
  return {
    state,
    hasTouch,
    setMode(mode) {
      if (!TOUCH_UI_MODES.includes(mode)) return;
      state.mode = mode;
      savePref('touch-ui', mode);
      update();
    },
    dispose() {
      for (const remove of listeners.splice(0).reverse()) remove();
      document.body.classList.remove('touch-ui', 'has-touch');
    }
  };
}

// 全画面にして、ブラウザーの操作に使われるキー（Ctrl+W など）を部屋の操作に割り当てる（Keyboard Lock API）。
// 戻り値は 'locked'・'released'・'unsupported'・'failed' のいずれか
export function createKeyboardLock() {
  const state = { locked: false };
  const onFullscreenChange = () => {
    if (!state.locked || document.fullscreenElement === document.documentElement) return;
    state.locked = false;
    navigator.keyboard?.unlock?.();
  };
  document.addEventListener('fullscreenchange', onFullscreenChange);
  async function toggle(codes) {
    const keyboard = navigator.keyboard;
    try {
      if (state.locked && document.fullscreenElement) {
        await document.exitFullscreen();
        return 'released';
      }
      if (!keyboard?.lock || !document.documentElement.requestFullscreen) return 'unsupported';
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      await keyboard.lock([...new Set(codes)]);
      state.locked = document.fullscreenElement === document.documentElement;
      return state.locked ? 'locked' : 'failed';
    } catch {
      return 'failed';
    }
  }
  return {
    state,
    toggle,
    dispose() {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      if (state.locked) navigator.keyboard?.unlock?.();
      state.locked = false;
    }
  };
}
