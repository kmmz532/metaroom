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
//   上部のバー（toolbar・toolbarEnd）のボタンは登録簿に残り、フック top-bar:buttons
//   （書き換え。ボタンの宣言の配列）で消す・書き換える・足せる。宣言は addButton と同じ形。
//   書き換え・追加には id が要る（id の無いボタンは除くことだけできる）。配列の順が並び順になる。
//   フックを登録・解除したときと addButton のときに反映する。戻り値の要素を remove() すると登録も消える
import { loadPref, savePref } from '../prefs.js';

export const TOP_BAR_MODES = ['auto', 'always', 'hidden'];
const TEMPORARY_HIDE_DELAY = 4000;
const HOVER_EDGE = 56;

const el = (tag, props = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export function createFrame({ title = '', help = null, barLabel = '', parent = document.body, autoHide = () => true, hooks } = {}) {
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
  // 上部のバーのボタンの登録簿。宣言（spec）と要素の組を持ち、フック
  // top-bar:buttons の結果に合わせて要素を出し入れ・書き換える。
  // 要素は作り直さない（持ち主が要素に付けた子要素や hidden の切り替えを壊さないため、
  // 書き換えは前回反映した宣言との差分だけを当てる）
  const TOP_BAR_AREAS = ['toolbar', 'toolbarEnd'];
  const BUTTON_KEYS = ['area', 'id', 'label', 'icon', 'className', 'shortcut', 'shortcutLabel', 'onClick'];
  const topBarButtons = []; // { spec, element, parts, rendered, hookAdded }
  const normalizeButton = (spec = {}) => ({
    area: 'toolbar', label: '', className: 'btn', ...spec
  });
  function buildButton() {
    const button = el('button', { type: 'button' });
    const parts = { icon: null, label: el('span'), hint: null, key: null };
    button.append(parts.label);
    return { button, parts };
  }
  function applyButton(entry, spec) {
    const prev = entry.rendered ?? {};
    const { element: button, parts } = entry;
    if (prev.id !== spec.id) button.id = spec.id ?? '';
    if (prev.className !== spec.className) button.className = spec.className ?? 'btn';
    if (prev.icon !== spec.icon) {
      if (spec.icon) {
        if (!parts.icon) {
          parts.icon = el('i', { ariaHidden: 'true' });
          button.prepend(parts.icon);
        }
        parts.icon.className = `icon fa-solid fa-${spec.icon}`;
      } else if (parts.icon) {
        parts.icon.remove();
        parts.icon = null;
      }
    }
    if (prev.label !== spec.label) parts.label.textContent = spec.label ?? '';
    if (prev.shortcut !== spec.shortcut || prev.shortcutLabel !== spec.shortcutLabel) {
      if (spec.shortcut) {
        button.dataset.shortcut = spec.shortcut;
        button.dataset.shortcutLabel = spec.shortcutLabel ?? spec.label ?? '';
        if (!parts.hint) {
          parts.key = el('span');
          parts.hint = el('span', { className: 'key-hint' }, [' [', parts.key, ']']);
          button.append(parts.hint);
        }
        parts.key.dataset.binding = spec.shortcut;
      } else {
        delete button.dataset.shortcut;
        delete button.dataset.shortcutLabel;
        parts.hint?.remove();
        parts.hint = null;
        parts.key = null;
      }
    }
    if (prev.onClick !== spec.onClick) {
      if (prev.onClick) button.removeEventListener('click', prev.onClick);
      if (spec.onClick) button.addEventListener('click', spec.onClick);
    }
    entry.rendered = spec;
  }
  function checkButtonSpec(spec) {
    if (!spec || typeof spec !== 'object')
      throw new Error('フック top-bar:buttons はボタンの宣言の配列を返す必要があります');
    for (const key of Object.keys(spec))
      if (!BUTTON_KEYS.includes(key))
        throw new Error(`フック top-bar:buttons: ボタン ${spec.id ?? '(idなし)'} に不明な項目 ${key} があります`);
    if (!TOP_BAR_AREAS.includes(spec.area ?? 'toolbar'))
      throw new Error(`フック top-bar:buttons: ボタン ${spec.id ?? '(idなし)'} の area は toolbar か toolbarEnd です`);
    if (spec.onClick !== undefined && typeof spec.onClick !== 'function')
      throw new Error(`フック top-bar:buttons: ボタン ${spec.id ?? '(idなし)'} の onClick は関数が必要です`);
  }
  let renderingButtons = false;
  let renderButtonsAgain = false;
  function renderTopBarButtons() {
    // フックの中から addButton されても壊れないよう、終わってからもう一度描く
    if (renderingButtons) {
      renderButtonsAgain = true;
      return;
    }
    renderingButtons = true;
    try {
      do {
        renderButtonsAgain = false;
        renderTopBarButtonsOnce();
      } while (renderButtonsAgain);
    } finally {
      renderingButtons = false;
    }
  }
  function renderTopBarButtonsOnce() {
    const registered = topBarButtons.filter((entry) => !entry.hookAdded).map((entry) => entry.spec);
    const specs = hooks ? hooks.applyFilters('top-bar:buttons', registered) : registered;
    if (!Array.isArray(specs))
      throw new Error('フック top-bar:buttons はボタンの宣言の配列を返す必要があります');
    // DOM を触る前に全部確かめる（不正なら今の表示のまま理由付きで失敗する）
    const ids = new Set();
    const plan = specs.map((raw) => {
      checkButtonSpec(raw);
      const spec = normalizeButton(raw);
      if (spec.id) {
        if (ids.has(spec.id)) throw new Error(`フック top-bar:buttons: ボタン ${spec.id} が重複しています`);
        ids.add(spec.id);
      }
      const entry =
        topBarButtons.find((candidate) => candidate.spec === raw) ??
        (spec.id ? topBarButtons.find((candidate) => candidate.spec.id === spec.id) : undefined);
      if (!entry && !spec.id)
        throw new Error('フック top-bar:buttons: 足す・書き換えるボタンには id が必要です');
      return { spec, entry };
    });
    const shown = new Set();
    for (const item of plan) {
      const { spec, entry: found } = item;
      let entry = found;
      if (!entry) {
        const { button, parts } = buildButton();
        entry = { spec, element: button, parts, rendered: null, hookAdded: true };
        topBarButtons.push(entry);
        watchRemoval(entry);
      }
      item.entry = entry;
      shown.add(entry);
      applyButton(entry, spec);
    }
    // 除かれたボタンは外すだけ（登録は残るので、フックを外せば戻る）。
    // フックで足したボタンは登録ごと消す
    for (const entry of [...topBarButtons]) {
      if (shown.has(entry)) continue;
      entry.detach();
      if (entry.hookAdded) topBarButtons.splice(topBarButtons.indexOf(entry), 1);
    }
    // 並び順は配列の順。管理外の要素（タイトル・アバター名など）は動かさず、
    // 管理しているボタンの順が合っているときは何もしない
    for (const area of TOP_BAR_AREAS) {
      const wanted = plan.filter(({ spec }) => spec.area === area).map(({ entry }) => entry.element);
      const current = [...areas[area].children].filter((node) => wanted.includes(node));
      if (current.length === wanted.length && current.every((node, i) => node === wanted[i])) continue;
      for (const node of wanted) areas[area].append(node);
    }
  }
  // 持ち主が要素を remove() したら登録も消す（プラグインを外したときに復活しない）
  function watchRemoval(entry) {
    const remove = entry.element.remove.bind(entry.element);
    entry.element.remove = () => {
      const index = topBarButtons.indexOf(entry);
      if (index >= 0) topBarButtons.splice(index, 1);
      remove();
    };
    entry.detach = remove;
  }
  function addButton(spec = {}) {
    const { area = 'toolbar' } = spec;
    if (!TOP_BAR_AREAS.includes(area)) {
      // 右下・操作ボタンは従来どおり（top-bar:buttons の対象外）
      const { id, label = '', icon, className, shortcut, shortcutLabel, onClick } = spec;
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
    checkButtonSpec(spec);
    const normalized = normalizeButton(spec);
    const { button, parts } = buildButton();
    const entry = { spec: normalized, element: button, parts, rendered: null, hookAdded: false };
    topBarButtons.push(entry);
    watchRemoval(entry);
    try {
      renderTopBarButtons();
    } catch (error) {
      topBarButtons.splice(topBarButtons.indexOf(entry), 1);
      throw error;
    }
    return button;
  }
  // フックの登録・解除で即座に反映する（設定画面の「開くたび」に当たる契機が無いため）
  const offHookChange = hooks?.onChange?.(({ kind, name }) => {
    if (!disposed && kind === 'filter' && name === 'top-bar:buttons') renderTopBarButtons();
  });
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
      offHookChange?.();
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
