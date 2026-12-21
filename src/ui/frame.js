// 画面の枠。上部のバー（タイトル・ツールバー）、通知と操作ガイド、操作ボタン、右下のボタン列を作る。
// 見た目は style.css（#top-bar・#toast-box・#help-card・#action-buttons・#view-bar）に合わせる。
// 上部のバーは、マウスを画面の上端へ寄せたときだけ出す。タッチ操作では、しばらく触れないと隠れ、上端のつまみで出す。
// これを自動（auto）とし、設定（top-bar）で常に表示（always）・非表示（hidden）にもできる。常に表示するときは、バーの下端の位置を CSS 変数 --top-bar-inset に入れる
//
//   const frame = createFrame({ title, help, parent, autoHide })
//     title: アプリ名 / help: 操作ガイドの中身（Node・プレーンテキスト・関数 (card) => void）
//     autoHide(): 省略可。false を返す間は上部のバーを出さない（ポインターロック中など）
//   frame.suppressTopBar({ allowHover: true }): タッチ端末のみ抑止する。既定では全端末を抑止。解除関数を返す。
//   frame.addButton({ area, id, label, icon, className, shortcut, shortcutLabel, onClick })
//     area: 'toolbar'（上部の左）・'toolbarEnd'（上部の右）・'view'（右下）
//     shortcut: keybind の ID。押すキーを表記に添え、updateKeyHints で今の割り当てに合わせる
import { loadPref, savePref } from '../prefs.js';

export const TOP_BAR_MODES = ['auto', 'always', 'hidden'];
const TEMPORARY_HIDE_DELAY = 4000;
const HOVER_EDGE = 56;

const el = (tag, props = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export function createFrame({ title = '', help = null, barLabel = '', parent = document.body, autoHide = () => true } = {}) {
  const toolbar = el(
    'div',
    { className: 'toolbar' },
    title ? [el('span', { className: 'app-title', textContent: title })] : []
  );
  const toolbarEnd = el('div', { className: 'toolbar' });
  const topBar = el('div', { id: 'top-bar', className: 'glass-panel' }, [toolbar, toolbarEnd]);
  const toast = el('div', { id: 'toast-box', className: 'glass-panel hidden' });
  toast.setAttribute('aria-live', 'polite');
  const helpCard = el('div', { id: 'help-card', className: 'glass-panel hidden' });
  if (typeof help === 'function') help(helpCard);
  else if (typeof help === 'string') helpCard.textContent = help;
  else if (help) helpCard.append(help);
  const handle = el('button', { type: 'button', id: 'top-bar-handle' }, [
    el('i', { className: 'icon fa-solid fa-chevron-down', ariaHidden: 'true' })
  ]);
  handle.setAttribute('aria-label', barLabel);
  const topArea = el('div', { id: 'top-area' }, [handle, topBar, el('div', { id: 'top-messages' }, [toast, helpCard])]);
  const actionButtons = el('div', { id: 'action-buttons' });
  const viewBar = el('div', { id: 'view-bar', className: 'glass-panel' });
  parent.prepend(topArea, actionButtons, viewBar);

  const areas = { toolbar, toolbarEnd, view: viewBar, action: actionButtons };
  const listeners = [];
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    listeners.push(() => target.removeEventListener(type, handler, options));
  };
  let disposed = false;
  function addButton({ area = 'toolbar', id, label = '', icon, className, shortcut, shortcutLabel, onClick } = {}) {
    const button = el('button', { type: 'button' });
    if (id) button.id = id;
    button.className = className ?? (area === 'view' ? '' : 'btn');
    if (icon) button.append(el('i', { className: `icon fa-solid fa-${icon}`, ariaHidden: 'true' }));
    button.append(el('span', { textContent: label }));
    if (shortcut) {
      button.dataset.shortcut = shortcut;
      button.dataset.shortcutLabel = shortcutLabel ?? label;
      const key = el('span');
      key.dataset.binding = shortcut;
      button.append(el('span', { className: 'key-hint' }, [' [', key, ']']));
    }
    if (onClick) button.addEventListener('click', onClick);
    areas[area].append(button);
    return button;
  }

  const suppressions = new Map();
  const fullySuppressed = () => [...suppressions.values()].some(allowHover => !allowHover);
  let mode = loadPref('top-bar', 'auto', (v) => TOP_BAR_MODES.includes(v), { share: 'top-bar' });
  const setTopBar = (visible) => document.body.classList.toggle('top-bar-visible', visible && mode !== 'hidden' && !fullySuppressed());
  let hideTimer;
  function cancelHide() {
    clearTimeout(hideTimer);
    hideTimer = undefined;
  }
  function showTemporarily() {
    cancelHide();
    setTopBar(true);
    hideTimer = setTimeout(() => {
      hideTimer = undefined;
      setTopBar(false);
    }, TEMPORARY_HIDE_DELAY);
    hideTimer.unref?.();
  }
  function showForTouch() {
    if (suppressions.size || document.pointerLockElement || autoHide() === false) return;
    showTemporarily();
  }
  const updateInset = () =>
    document.body.style.setProperty(
      '--top-bar-inset',
      `${mode === 'always' ? Math.round(topBar.getBoundingClientRect().bottom) : 0}px`
    );
  function updateMode() {
    if (mode === 'hidden') setTopBar(false);
    document.body.classList.toggle('top-bar-off', mode === 'hidden');
    document.body.classList.toggle('top-bar-pinned', mode === 'always' && !fullySuppressed());
    updateInset();
  }
  function updateSuppression() {
    topBar.hidden = fullySuppressed();
    topBar.classList.toggle('hover-only', suppressions.size > 0 && !topBar.hidden);
    if (topBar.hidden) setTopBar(false);
    updateMode();
  }
  function suppressTopBar({ allowHover = false } = {}) {
    const token = Symbol('top-bar');
    suppressions.set(token, allowHover === true);
    updateSuppression();
    return () => {
      if (!suppressions.delete(token)) return;
      updateSuppression();
    };
  }
  // Observe real mouse movement before game controls can stop propagation.
  // Pointer-lock events have a fixed clientY, not a real cursor location.
  function onMouse(e) {
    if (e.pointerType !== 'mouse') return;
    cancelHide();
    const hover = e.clientY <= HOVER_EDGE || topBar.matches(':hover') || e.composedPath?.().includes(topBar);
    setTopBar(!document.pointerLockElement && autoHide() !== false && hover);
  }
  listen(window, 'pointermove', onMouse, { capture: true, passive: true });
  listen(window, 'pointerover', onMouse, { capture: true, passive: true });
  listen(window, 'pointerout', (e) => {
    if (e.pointerType === 'mouse' && !e.relatedTarget) {
      cancelHide();
      setTopBar(false);
    }
  }, { capture: true, passive: true });
  listen(window, 'blur', () => { cancelHide(); setTopBar(false); });
  // Escape releases the mouse in the 3D view. Briefly reveal the toolbar
  // even if the browser restores the cursor at the center of the viewport.
  let wasLocked = Boolean(document.pointerLockElement);
  listen(document, 'pointerlockchange', () => {
    const locked = Boolean(document.pointerLockElement);
    cancelHide();
    if (locked) setTopBar(false);
    else if (wasLocked && autoHide() !== false && mode === 'auto' && !fullySuppressed()) showTemporarily();
    wasLocked = locked;
  });
  listen(handle, 'click', showForTouch);
  // バーを操作している間は隠さない
  listen(topBar, 'pointerdown', (e) => {
    if (e.pointerType !== 'mouse') showForTouch();
  });
  const resizeObserver = new ResizeObserver(updateInset);
  resizeObserver.observe(topBar);
  updateMode();
  // タッチ端末では、バーがあることが分かるよう、開いた直後だけ出す
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) showForTouch();

  return {
    topArea,
    topBar,
    toolbar,
    toolbarEnd,
    toast,
    helpCard,
    actionButtons,
    viewBar,
    addButton,
    toggleHelp: (force) => helpCard.classList.toggle('hidden', force === undefined ? undefined : !force),
    hideTopBar: () => { cancelHide(); setTopBar(false); },
    suppressTopBar,
    topBarMode: () => mode,
    setTopBarMode(value) {
      if (disposed || !TOP_BAR_MODES.includes(value)) return;
      mode = value;
      savePref('top-bar', value);
      updateMode();
    },
    dispose() {
      if (disposed) return false;
      disposed = true;
      cancelHide();
      resizeObserver.disconnect();
      for (const remove of listeners.splice(0).reverse()) remove();
      setTopBar(false);
      document.body.classList.remove('top-bar-off', 'top-bar-pinned', 'top-bar-visible');
      document.body.style.removeProperty('--top-bar-inset');
      topArea.remove();
      actionButtons.remove();
      viewBar.remove();
      return true;
    }
  };
}
