// 共通のダイアログ（設定・持ち物・ホワイトボードなど）。一度に1つだけ開く。
//   t(key): 表示する文字列 / hooks: 省略可
//     判定のフック dialog:open（kind）で開くのを取りやめられる
//     通知のフック dialog:open（kind）・dialog:close（kind）で、開閉に合わせた処理を行える
//   parent: ダイアログを置く要素
import { createElement as el } from '../util.js';

// ダイアログの外（背景）の上のイベントか
export function isBackdrop(dialog, e) {
  const r = dialog.getBoundingClientRect();
  return (
    e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
  );
}

export function createDialog({ t = (key) => key, hooks, parent = document.body } = {}) {
  const dialog = el('dialog', 'game-dialog');
  dialog.setAttribute('aria-labelledby', 'game-dialog-title');
  // Give the native dialog a non-editable initial focus before showModal().
  const title = el('h2', '', { id: 'game-dialog-title', tabIndex: -1 });
  title.setAttribute('autofocus', '');
  const content = el('div', 'game-dialog-content');
  const actions = el('div', 'game-dialog-actions');
  const closeButton = el('button', 'btn', { type: 'button', textContent: t('metaroom.dialog.close') });
  let kind = '';
  let closeListeners = [];
  let onDrag = null;

  // 閉じた後の状態に戻す。close イベントは後から届くため、closeDialog からも呼ぶ。
  // 閉じてすぐ別のダイアログを開いたときは、前のダイアログの close イベントを無視する
  const reset = () => {
    if (!kind || dialog.open) return;
    const closed = kind;
    kind = '';
    const listeners = closeListeners;
    closeListeners = [];
    hooks?.emit('dialog:close', closed);
    for (const listener of listeners) listener();
  };
  function closeDialog() {
    if (!dialog.open) return;
    dialog.close();
    reset();
  }
  closeButton.addEventListener('click', closeDialog);
  dialog.addEventListener('close', reset);
  // ダイアログの外（背景）をクリックしたら閉じる。中で押して外で離したときは閉じない
  let pressedOutside = false;
  let last = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = isBackdrop(dialog, e);
    last = e;
  });
  dialog.addEventListener('pointermove', (e) => {
    if (!onDrag || !pressedOutside || !e.buttons) return;
    onDrag(e.clientX - last.clientX, e.clientY - last.clientY);
    last = e;
  });
  dialog.addEventListener('click', (e) => {
    if (pressedOutside && !onDrag && isBackdrop(dialog, e)) closeDialog();
    pressedOutside = false;
  });
  dialog.append(title, content, actions);
  parent.appendChild(dialog);

  // 開いているダイアログの種類（kind を省くと、どれか開いているか）
  const isDialogOpen = (which) => dialog.open && (which === undefined || kind === which);

  // confirm を渡すと「キャンセル」と並べて置く。開けなかったときは false を返す
  // onDrag(dx, dy) を渡すと、背景を押しても閉じず、背景のドラッグを知らせる。closeLabel は閉じるボタンの文言
  function openDialog(which, heading, body, confirm, { onDrag: drag = null, closeLabel = null } = {}) {
    if (dialog.open || (hooks && !hooks.check('dialog:open', which))) return false;
    kind = which;
    onDrag = drag;
    dialog.dataset.kind = which;
    closeButton.textContent = closeLabel ?? t(confirm ? 'metaroom.dialog.cancel' : 'metaroom.dialog.close');
    actions.replaceChildren(closeButton, ...(confirm ? [confirm] : []));
    title.textContent = heading;
    content.replaceChildren(body);
    if (document.pointerLockElement) document.exitPointerLock();
    hooks?.emit('dialog:open', which);
    dialog.showModal();
    // 下の方のボタンにフォーカスが移っても、先頭から見せる
    dialog.scrollTop = 0;
    return true;
  }
  // 次に閉じたときに1回だけ呼ぶ
  const onDialogClose = (listener) => {
    closeListeners.push(listener);
  };
  function dialogIcon(icon) {
    const element = el('i', `fa-solid fa-${icon}`);
    element.setAttribute('aria-hidden', 'true');
    return element;
  }
  return { element: dialog, isDialogOpen, openDialog, closeDialog, onDialogClose, dialogIcon };
}
