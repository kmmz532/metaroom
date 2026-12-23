// プレイヤーの入力の登録。キー・Esc・右クリック・ピンチ・画面のボタンを、操作（command）や視点につなぐ。
// createPlayer が、部品を作り終えた後に1度だけ呼ぶ
import { matchesBinding } from '../input/key-bindings.js';
import { createPinchZoom } from '../input/touch.js';

// メニューを開いている間と写真モードの間に使える操作
const MENU_COMMANDS = ['menu', 'sit', 'crouch', 'jump', 'prone'];

// 視点ボタンの要素を用意する。既にあればそれを使い、無ければ右下の
// ボタン列（frame の view 領域）へ足す。script版のようにHTMLへ書かなくても
// 視点切替が出る。id に null / false を渡すと作らない
export function ensureViewButton(frame, id) {
  if (!id) return { element: null, created: false };
  const existing = document.getElementById(id);
  if (existing) return { element: existing, created: false };
  if (!frame?.addButton) return { element: null, created: false };
  return { element: frame.addButton({ area: 'view', id }), created: true };
}

export function bindPlayerInput(
  { app, renderer, keyboard, look, view, photo, sitting, movement },
  { touchButtons = {}, viewButton = 'btn-view', photoButton = 'btn-photo' } = {}
) {
  const { t, hooks, dialog, controls } = app;
  const { bindings } = controls;
  const listeners = [];
  const hookDisposers = [];
  let disposed = false;
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    listeners.push(() => target.removeEventListener(type, handler, options));
  };

  // 写真モードのボタン
  if (photoButton) {
    const button = document.getElementById(photoButton);
    if (button) listen(button, 'click', () => photo.toggle());
  }
  // 視点のボタン。押すと視点を切り替え、今の視点を表示する（updateCamera で更新する）。
  // 要素が無ければ右下のボタン列へ自動で足す（input: { viewButton: null } で出さない）
  const { element: viewButtonElement, created: createdViewButton } = ensureViewButton(app.frame, viewButton);
  let shownViewMode = null;
  const updateViewButton = () => {
    if (!viewButtonElement || shownViewMode === view.state.mode) return;
    shownViewMode = view.state.mode;
    viewButtonElement.textContent = t('metaroom.player.viewButton', {
      mode: t(`metaroom.player.view.${shownViewMode}`)
    });
  };
  if (viewButtonElement) listen(viewButtonElement, 'click', () => view.cycle());
  updateViewButton();
  // Esc はフック escape（書き換え）で、手前に開いているものを1つだけ閉じる。閉じたら true を返す
  hookDisposers.push(hooks.filter('escape', (done) => done || (app.menu.state.open && (app.menu.back(), true)), { priority: 20 }));
  hookDisposers.push(hooks.filter('escape', (done) => done || (photo.state.active && (photo.toggle(), true)), { priority: 50 }));
  // メニューを開いている間に使える操作。写真モードの間も、ほかの操作はそのまま使える。フック input:command（書き換え）で変えられる
  hookDisposers.push(hooks.filter('input:command', (ok, id) => {
    // 画面を開いている間は部屋の操作をしない（Esc は閉じるために受け付ける）
    if (!ok || app.modal.isOpen()) return false;
    if (app.menu.state.open) return MENU_COMMANDS.includes(id);
    return true;
  }));
  // 写真モードで Alt を離したときに、ブラウザーのメニューへ移らないようにする
  for (const type of ['keydown', 'keyup'])
    listen(globalThis, type, (e) => {
      if (e.key === 'Alt' && photo.state.active) e.preventDefault();
    });
  listen(globalThis, 'keydown', (e) => {
    // プラグインはフック input:keydown（判定）でキーを先に受け取れる。false を返すとここでは扱わない
    if (!hooks.check('input:keydown', e)) return;
    // ダイアログを開いている間は、そのダイアログと同じ ID の操作のキーで閉じる（インベントリのキーなど）
    if (dialog.isDialogOpen() && !e.repeat) {
      const id = Object.keys(bindings).find(
        (name) => matchesBinding(e.code, bindings[name]) && dialog.isDialogOpen(name)
      );
      if (id) {
        e.preventDefault();
        dialog.closeDialog();
        return;
      }
    }
    if (dialog.isDialogOpen() || e.repeat || keyboard.isTyping(e)) return;
    if (e.code === 'Escape') {
      look.hideCursor(false);
      hooks.applyFilters('escape', false);
      return;
    }
    if (look.prefersDrag && keyboard.isMovementKey(e.code) && !app.menu.state.open) look.hideCursor(true);
    controls.dispatch(e, (id) => hooks.applyFilters('input:command', true, id));
  });
  // 部屋の上で右クリックすると、操作 interact を実行する。フック input:interact-click（判定）で止められる
  const canvas = renderer.domElement;
  // 2本指のピンチでズームする
  const pinch = createPinchZoom(canvas, (factor) => view.zoom(factor), {
    onEnd: () => look.cancel(),
    blocked: () => app.modal.isOpen() || app.menu.state.open
  });
  // 入力が途切れたら（ウィンドウのフォーカス喪失・タブ非表示）、
  // 押しっぱなしの後始末をフック input:cancel（理由付き）で知らせる。
  // 乗り物・ペイントなどは各自で blur を聞かず、これを受ける
  const cancelInput = (reason) => {
    pinch.reset();
    keyboard.releaseKeys();
    hooks.emit('input:cancel', { reason });
  };
  listen(globalThis, 'blur', () => cancelInput('blur'));
  listen(document, 'visibilitychange', () => {
    if (document.hidden) cancelInput('hidden');
  });
  const isRoomClick = (e) => e.target === canvas || document.pointerLockElement === canvas;
  const unbindRoomRightClick = bindRoomRightClick(globalThis, {
    isRoomClick,
    canInteract: (e) => !app.modal.isOpen() && !app.menu.state.open && hooks.check('input:interact-click', e),
    interact: () => controls.run('interact')
  });
  // タッチ用のボタン。押すと同じ名前の操作を実行する
  const buttons = {
    jump: 'btn-touch-jump',
    sit: 'btn-touch-sit',
    prone: 'btn-touch-prone',
    crouch: 'btn-touch-crouch',
    ...touchButtons
  };
  // 座るボタンは、近くに椅子があればそこに座る（キーの sit は差し替えられるため、ここでは直接座る）
  const press = { sit: () => sitting.toggle() };
  for (const [id, elementId] of Object.entries(buttons))
    if (elementId)
      (() => {
        const button = document.getElementById(elementId);
        if (button) listen(button, 'click', () => (press[id] ? press[id]() : controls.run(id)));
      })();

  // 今できない操作のボタンを薄く表示する（aria-disabled）。押すと、できない理由を表示する
  const proneButton = document.getElementById('btn-touch-prone');
  let checkedAt = 0;

  return {
    isPinching: () => pinch.isPinching(),
    // 横になれるかを、タッチ用のボタンに表示する（毎フレーム呼ぶ。周りの当たり判定を調べるため、間隔を空けて確かめる）
    updateTouchButtons() {
      const now = performance.now();
      if (!proneButton || !document.body.classList.contains('touch-ui') || now - checkedAt < 200) return;
      checkedAt = now;
      const disabled = String(!movement.canToggleProne());
      if (proneButton.getAttribute('aria-disabled') !== disabled) proneButton.setAttribute('aria-disabled', disabled);
    },
    // 視点のボタンに、今の視点を表示する（毎フレーム呼ぶ）
    updateViewButton,
    dispose() {
      if (disposed) return false;
      disposed = true;
      pinch.dispose();
      unbindRoomRightClick();
      for (const remove of listeners.splice(0).reverse()) remove();
      for (const off of hookDisposers.splice(0).reverse()) off();
      if (createdViewButton) viewButtonElement?.remove();
      return true;
    }
  };
}

// タッチのボタンに、深くしゃがんでいるか・横になっているかを出す
export function showCrouchButton(active) {
  const button = document.getElementById('btn-touch-crouch');
  if (button && button.getAttribute('aria-pressed') !== String(active))
    button.setAttribute('aria-pressed', String(active));
}
export function showProneButton(active, t) {
  const button = document.getElementById('btn-touch-prone');
  if (!button) return;
  button.setAttribute('aria-pressed', String(active));
  button.textContent = t(active ? 'metaroom.player.touch.rise' : 'metaroom.player.touch.prone');
}

// A right press can open a modal and release pointer lock before the browser
// dispatches contextmenu. Remember the originating gesture, not its new target.
export function bindRoomRightClick(target, { isRoomClick, canInteract, interact }) {
  let consumed = false;
  const listeners = [];
  const listen = (type, handler) => {
    target.addEventListener(type, handler, true);
    listeners.push(() => target.removeEventListener(type, handler, true));
  };
  listen('pointerdown', (e) => {
    consumed = e.button === 2 && isRoomClick(e);
    if (!consumed) return;
    e.preventDefault();
    if (canInteract(e)) interact();
  }, true);
  listen('contextmenu', (e) => {
    if (consumed || isRoomClick(e)) e.preventDefault();
    consumed = false;
  }, true);
  listen('keydown', () => { consumed = false; });
  listen('pointercancel', () => { consumed = false; });
  return () => {
    for (const remove of listeners.splice(0).reverse()) remove();
    consumed = false;
  };
}
