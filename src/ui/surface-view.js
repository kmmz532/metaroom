// 3D の面（モニター・看板など）の正面へカメラを寄せ、その面に HTML を重ねて操作できるようにする。
// hooks は view:override などのフック、modal は開いている画面の管理（createMetaroom のもの）
import { createSurfaceCamera } from './surface-camera.js';

function layer(className, style) {
  const el = document.createElement('div');
  el.className = className;
  el.style.cssText = style;
  el.style.display = 'none';
  return el;
}

// id: modal の id。className: 重ねる枠と閉じるボタンの欄に付けるクラス。closeLabel: 閉じるボタンの文言
export function createSurfaceView({ camera, modal, hooks, id, label, closeLabel, className = '', now }) {
  // zoom: 1 は、UI の大きさの設定に左右されず 3D の面と位置を合わせるため
  const frame = layer(
    `surface-view-frame ${className}`,
    'position:fixed;z-index:35;overflow:hidden;box-sizing:border-box;outline:none;touch-action:pan-y;transition:opacity .16s;container-type:size;zoom:1 !important'
  );
  frame.setAttribute('role', 'dialog');
  frame.setAttribute('aria-modal', 'true');
  frame.setAttribute('aria-label', label);
  frame.tabIndex = -1;
  const bar = layer(
    `surface-view-bar ${className}`,
    'position:fixed;z-index:36;bottom:max(16px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%)'
  );
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'btn';
  closeButton.style.minHeight = '44px';
  closeButton.textContent = closeLabel;
  bar.append(closeButton);
  document.body.append(frame, bar);

  // 寄る途中は 3D の面と形がずれるため、寄り切ってから重ねる
  function show(on) {
    frame.style.opacity = on ? '1' : '0';
    frame.style.pointerEvents = on ? 'auto' : 'none';
  }
  const view = createSurfaceCamera({
    camera,
    hooks,
    now,
    barHeight: () => bar.offsetHeight,
    onSettle: show,
    onClosed() {
      frame.style.display = bar.style.display = 'none';
      frame.replaceChildren();
      document.body.classList.remove('surface-view-open');
      modal.close(id);
    }
  });
  const { active } = view;
  function close(options) {
    bar.style.display = 'none';
    view.close(options);
  }
  // surface は surface-camera.js と同じ。開いている間に呼ぶと、視点はそのままで中身だけを差し替える
  function open(surface, body) {
    const fresh = !active();
    if ((fresh && modal.isOpen()) || !view.open(surface)) return false;
    frame.replaceChildren(body);
    if (fresh) {
      show(false);
      frame.style.display = bar.style.display = 'block';
      if (document.pointerLockElement) document.exitPointerLock();
      modal.open(id);
      document.body.classList.add('surface-view-open');
    }
    frame.focus({ preventScroll: true });
    return true;
  }
  function placeFrame() {
    const rect = view.rect();
    if (rect) for (const [side, px] of Object.entries(rect)) frame.style[side] = `${px}px`;
  }

  closeButton.addEventListener('click', () => close());
  for (const el of [frame, bar]) {
    for (const event of ['pointerdown', 'pointerup', 'touchstart', 'wheel', 'contextmenu']) {
      el.addEventListener(event, (e) => e.stopPropagation());
    }
    // Tab は、重ねた面と閉じるボタンの中だけを移る
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      e.preventDefault();
      const items = [...frame.querySelectorAll('button:not(:disabled):not([tabindex="-1"]), [role="tabpanel"][tabindex="0"]'), closeButton];
      const i = items.indexOf(document.activeElement);
      const next = i < 0 ? (e.shiftKey ? items.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + items.length) % items.length;
      items[next].focus();
    });
  }
  hooks.guard('dialog:open', () => !active());
  hooks.guard('input:keydown', (e) => {
    if (!active() || e.key !== 'Escape') return true;
    e.preventDefault();
    close();
    return false;
  });
  hooks.on('player:render', placeFrame, { active });
  return {
    active,
    open,
    close,
    dispose() {
      close({ instant: true });
      frame.remove();
      bar.remove();
    }
  };
}
