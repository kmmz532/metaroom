// 画面の端に開き、アバターを正面から見ながら操作する画面。
// 背景の操作: ドラッグで視点を回す、Alt か右ボタンのドラッグ・2本指・WASD で見る位置を動かす、ホイール・ピンチで拡大する
import { BODY_PARTS, VIEW } from '../player/view-camera.js';
import { createElement as el } from '../util.js';
import './side-dialog.css';

const KEY_SPEED = 350; // WASD で動かす速さ（px/秒）
const KEYS = { KeyW: [0, 1], KeyS: [0, -1], KeyA: [1, 0], KeyD: [-1, 0] };

// 背景での操作を受け付ける。戻り値は取り消す関数
// claimPointer(e) が { move, up, cancel } を返したら、その1本指は回転ではなく
// そちらが使う（ペイントなど）。2本目が触れたら cancel してピンチに切り替える
function bindViewControls(element, { view, rotate, claimPointer = null }) {
  const abort = new AbortController();
  const listen = (target, type, fn, options) => target.addEventListener(type, fn, { signal: abort.signal, ...options });
  const outside = (e) => {
    const r = element.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  const pointers = new Map();
  listen(element, 'pointerdown', (e) => {
    if (e.target !== element || !outside(e)) return;
    e.preventDefault();
    element.setPointerCapture(e.pointerId);
    // 2本目が触れたら、1本目の占有（ペイントなど）は取り消してピンチにする
    for (const pointer of pointers.values()) {
      pointer.claim?.cancel();
      pointer.claim = null;
    }
    const claim = pointers.size === 0 ? claimPointer?.(e) : null;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2, claim });
  });
  listen(element, 'pointermove', (e) => {
    const pointer = pointers.get(e.pointerId);
    if (!pointer) return;
    if (pointer.claim) {
      pointer.claim.move(e);
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      return;
    }
    const dx = e.clientX - pointer.x;
    const dy = e.clientY - pointer.y;
    const other = [...pointers.values()].find((p) => p !== pointer);
    if (other) {
      const before = Math.hypot(pointer.x - other.x, pointer.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      view.panBody(dx / 2, dy / 2);
      if (before > 0 && after > 0) view.zoomBody(before / after, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
    } else if (pointer.pan || e.altKey) view.panBody(dx, dy);
    else rotate(dx * 0.008, dy * 0.005);
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    listen(element, type, (e) => {
      const pointer = pointers.get(e.pointerId);
      if (!pointer) return;
      pointers.delete(e.pointerId);
      if (type === 'pointerup') pointer.claim?.up(e);
      else pointer.claim?.cancel();
    });
  listen(element, 'contextmenu', (e) => {
    if (outside(e)) e.preventDefault();
  });
  listen(
    element,
    'wheel',
    (e) => {
      if (!outside(e)) return;
      e.preventDefault();
      view.zoomBody(Math.exp(e.deltaY * 0.0012), e.clientX, e.clientY);
    },
    { passive: false }
  );

  // 押している間、動かし続ける
  const held = new Set();
  let frame = 0;
  let last = 0;
  function step(now) {
    frame = 0;
    if (held.size === 0 || abort.signal.aborted) return;
    const distance = (Math.min(100, now - last) / 1000) * KEY_SPEED;
    last = now;
    for (const code of held) view.panBody(KEYS[code][0] * distance, KEYS[code][1] * distance);
    frame = requestAnimationFrame(step);
  }
  listen(window, 'keydown', (e) => {
    // ブラウザーのメニューへ移らないようにする
    if (e.key === 'Alt') e.preventDefault();
    if (!KEYS[e.code] || e.ctrlKey || e.metaKey || e.target.closest?.('input, textarea, [contenteditable="true"]'))
      return;
    e.preventDefault();
    if (held.size === 0) {
      last = performance.now();
      if (!frame) frame = requestAnimationFrame(step);
    }
    held.add(e.code);
  });
  listen(window, 'keyup', (e) => held.delete(e.code));
  listen(window, 'blur', () => held.clear());
  return () => {
    cancelAnimationFrame(frame);
    abort.abort();
  };
}

// part: 最初に見る部分（view-camera.js の BODY_PARTS）/ closeLabel: 閉じるボタンの文言（省略可）
export function openBesideAvatar({ dialog, t, title, body, view, rotate, part = 'full', target = null, claimPointer = null, closeLabel = null }) {
  const { mode, yaw, pitch } = view.state;
  const text = (key) => t(`metaroom.bodyView.${key}`);
  const parts = el('div', 'side-dialog-parts');
  parts.setAttribute('role', 'group');
  parts.setAttribute('aria-label', text('title'));
  for (const id of Object.keys(BODY_PARTS)) {
    const button = el('button', '', { type: 'button', textContent: text(id) });
    button.addEventListener('click', () => view.focusBody(id));
    parts.append(button);
  }
  const row = el('div', 'side-dialog-row');
  row.append(el('span', '', { textContent: text('title') }), parts, el('small', '', { textContent: text('help') }));
  body.prepend(row);
  // onDrag を渡し、背景を押しても閉じないようにする。操作は bindViewControls が扱う
  if (!dialog.openDialog('side-dialog', title, body, null, { onDrag() {}, closeLabel })) return false;
  if (mode !== VIEW.SECOND) view.setMode(VIEW.SECOND);
  if (target) view.setBodyTarget(target);
  // この画面に隠れない範囲に写す
  const fit = () => {
    const r = dialog.element.getBoundingClientRect();
    const below = r.width > window.innerWidth * 0.7;
    view.setBodyFrame(below ? { bottom: window.innerHeight - r.top } : { right: window.innerWidth - r.left });
  };
  fit();
  view.focusBody(part);
  window.addEventListener('resize', fit);
  const unbind = bindViewControls(dialog.element, { view, rotate, claimPointer });
  dialog.onDialogClose(() => {
    unbind();
    window.removeEventListener('resize', fit);
    view.setBodyFrame(null);
    if (target) view.setBodyTarget(null);
    if (mode !== VIEW.SECOND && view.state.mode === VIEW.SECOND) view.setMode(mode);
    if (target) {
      view.setYaw(yaw);
      view.setPitch(pitch);
    }
  });
  return true;
}

// 見出し付きのスライダー。value() は表示する値、format(値) は右端に表示する文字列（省略可）
export function createSlider({ label, min, max, step = 1, value, onInput, format = null }) {
  const element = el('label', 'side-dialog-slider');
  const input = el('input', '', { type: 'range', min, max, step });
  const name = el('span', '', { textContent: label });
  const output = format && el('output');
  input.addEventListener('input', () => onInput(Number(input.value)));
  element.append(name, input, ...(output ? [output] : []));
  return {
    element,
    setLabel: (text) => {
      name.textContent = text;
    },
    setRange: (low, high) => {
      [min, max] = [low, high];
      Object.assign(input, { min, max });
    },
    refresh() {
      const current = value();
      input.value = String(current);
      input.style.setProperty('--fill', `${((Number(input.value) - min) / (max - min)) * 100}%`);
      if (output) output.textContent = format(current);
    }
  };
}
