// 画面の座標（CSS の px）を指して、HTML の部品をマウスと同じように操作する。実際のポインターがない場所（VR など）で使う。
// 押す・離す・動かす・スクロールを、ブラウザーが送るものと同じ順のイベントに直す
const POINTER_ID = 9001;
const CONTROLS = 'button, a[href], input, select, textarea, summary, label, [role="button"], [role="tab"], [role="slider"], [tabindex]:not([tabindex="-1"])';

// 指している所から、操作できる部品を探す
export const controlAt = (element) => element?.closest?.(CONTROLS) ?? null;

export function createVirtualPointer({ exclude = () => false } = {}) {
  let hovered = null;
  let pressed = null;
  let captured = null;
  let at = { x: -1, y: -1 };
  const chain = (element) => {
    const list = [];
    for (let e = element; e; e = e.parentElement) list.push(e);
    return list;
  };
  function send(target, kind, { bubbles = true, buttons = pressed ? 1 : 0, button = 0, related = null } = {}) {
    if (!target?.isConnected) return true;
    const options = {
      bubbles, cancelable: bubbles, composed: true, view: window, clientX: at.x, clientY: at.y, button, buttons,
      relatedTarget: related, detail: kind === 'click' ? 1 : 0
    };
    const PointerType = globalThis.PointerEvent ?? MouseEvent;
    return target.dispatchEvent(
      kind.startsWith('pointer') || kind === 'click' || kind.endsWith('capture')
        ? new PointerType(kind, { ...options, pointerId: POINTER_ID, pointerType: 'mouse', isPrimary: true })
        : new MouseEvent(kind, options)
    );
  }
  // ブラウザーは、実在しないポインターの捕捉を断る。このポインターだけ自分で扱う
  const native = {};
  function install() {
    if (native.set) return;
    const proto = Element.prototype;
    Object.assign(native, { set: proto.setPointerCapture, release: proto.releasePointerCapture, has: proto.hasPointerCapture });
    proto.setPointerCapture = function (id) {
      if (id !== POINTER_ID) return native.set.call(this, id);
      if (pressed) captured = this;
    };
    proto.releasePointerCapture = function (id) {
      if (id !== POINTER_ID) return native.release.call(this, id);
      if (captured === this) releaseCapture();
    };
    proto.hasPointerCapture = function (id) {
      return id === POINTER_ID ? captured === this : native.has.call(this, id);
    };
  }
  function uninstall() {
    if (!native.set) return;
    Object.assign(Element.prototype, { setPointerCapture: native.set, releasePointerCapture: native.release, hasPointerCapture: native.has });
    native.set = null;
  }
  function releaseCapture() {
    const target = captured;
    captured = null;
    if (target) send(target, 'lostpointercapture');
  }

  const pick = (x, y) => {
    const element = document.elementFromPoint(x, y);
    return !element || exclude(element) ? null : element;
  };
  function hover(next) {
    if (next === hovered) return;
    const before = chain(hovered), after = chain(next);
    const last = hovered;
    hovered = next;
    if (last) for (const kind of ['pointerout', 'mouseout']) send(last, kind, { related: next });
    for (const element of before) if (!after.includes(element)) for (const kind of ['pointerleave', 'mouseleave']) send(element, kind, { bubbles: false, related: next });
    if (next) for (const kind of ['pointerover', 'mouseover']) send(next, kind, { related: last });
    for (const element of after.reverse()) if (!before.includes(element)) for (const kind of ['pointerenter', 'mouseenter']) send(element, kind, { bubbles: false, related: last });
  }
  // スライダーは、ブラウザーの既定の動作が起きないため、位置から値を決める
  function slide(element) {
    const r = element.getBoundingClientRect();
    const min = Number(element.min || 0), max = Number(element.max || 100);
    const step = element.step === 'any' ? 0 : Number(element.step || 1);
    const knob = Math.min(16, r.width / 2);
    const share = Math.min(1, Math.max(0, (at.x - r.left - knob / 2) / (r.width - knob)));
    const raw = min + share * (max - min);
    const value = String(step ? Number((min + Math.round((raw - min) / step) * step).toPrecision(12)) : raw);
    if (value === element.value) return;
    element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // 選択肢の一覧はブラウザーが画面の外に出すため、押すたびに次の項目へ進める
  function nextOption(element) {
    const options = [...element.options];
    for (let i = 1; i <= options.length; i++) {
      const index = (element.selectedIndex + i) % options.length;
      if (options[index].disabled) continue;
      if (index === element.selectedIndex) return;
      element.selectedIndex = index;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
  }

  function move(x, y) {
    if (x === at.x && y === at.y) return hovered;
    at = { x, y };
    if (!captured) hover(pick(x, y));
    const target = captured ?? hovered ?? document.body;
    send(target, 'pointermove');
    send(target, 'mousemove');
    if (pressed?.slider) slide(pressed.slider);
    return hovered;
  }
  // target を渡すと、指している所に関係なく、その要素を押す
  function down(target = hovered) {
    if (!target || pressed) return false;
    const control = controlAt(target);
    if (control?.disabled) return true;
    pressed = { target, slider: control?.matches('input[type="range"]') ? control : null };
    const go = send(target, 'pointerdown');
    if (go && send(target, 'mousedown')) {
      const focusable = target.closest('input, select, textarea, button, a[href], [tabindex]');
      if (focusable) focusable.focus({ preventScroll: true });
      else if (document.activeElement !== document.body) document.activeElement?.blur?.();
    }
    if (pressed?.slider) slide(pressed.slider);
    return true;
  }
  function up() {
    if (!pressed) return;
    const { target, slider } = pressed;
    const over = captured ?? hovered ?? target;
    send(over, 'pointerup', { buttons: 0 });
    pressed = null;
    releaseCapture();
    send(over, 'mouseup', { buttons: 0 });
    if (slider) slider.dispatchEvent(new Event('change', { bubbles: true }));
    // 押した所と離した所の、共通の親を押したことにする
    const common = target.isConnected ? chain(target).find((element) => element.contains(over)) : null;
    if (!common) return;
    if (common.tagName === 'SELECT') nextOption(common);
    send(common, 'click', { buttons: 0 });
  }
  function cancel() {
    if (pressed) send(captured ?? pressed.target, 'pointercancel', { buttons: 0 });
    pressed = null;
    releaseCapture();
    hover(null);
    at = { x: -1, y: -1 };
  }
  // 指している所の、スクロールできる一番内側の要素を動かす
  function scroll(dx, dy) {
    for (const element of chain(hovered)) {
      const style = getComputedStyle(element);
      const canY = dy && /auto|scroll/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
      const canX = dx && /auto|scroll/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
      if (!canX && !canY) continue;
      element.scrollBy({ left: canX ? dx : 0, top: canY ? dy : 0, behavior: 'instant' });
      return true;
    }
    return false;
  }
  return {
    install, uninstall, move, down, up, cancel, scroll, leave: () => { if (!pressed) { hover(null); at = { x: -1, y: -1 }; } },
    hovered: () => hovered, pressing: () => pressed !== null
  };
}
