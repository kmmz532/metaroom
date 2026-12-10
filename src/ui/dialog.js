// 共通のダイアログ（設定・持ち物・ホワイトボードなど）。一度に1つだけ開く。
//   t(key): 表示する文字列 / hooks: 省略可
//     判定のフック dialog:open（kind）で開くのを取りやめられる
//     通知のフック dialog:open（kind）・dialog:close（kind）で、開閉に合わせた処理を行える
//   parent: ダイアログを置く要素
const el = (tag, className = '', props = {}) => Object.assign(document.createElement(tag), { className, ...props });

export function createDialog({ t = (key) => key, hooks, parent = document.body } = {}) {
  const dialog = el('dialog', 'game-dialog');
  dialog.setAttribute('aria-labelledby', 'game-dialog-title');
  const title = el('h2', '', { id: 'game-dialog-title' });
  const content = el('div', 'game-dialog-content');
  const actions = el('div', 'game-dialog-actions');
  const closeButton = el('button', 'btn', { type: 'button', textContent: t('metaroom.dialog.close') });
  let kind = '';

  // 閉じた後の状態に戻す。close イベントは後から届くため、closeDialog からも呼ぶ
  const reset = () => {
    if (!kind) return;
    const closed = kind;
    kind = '';
    hooks?.emit('dialog:close', closed);
  };
  closeButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', reset);
  // ダイアログの外（背景）をクリックしたら閉じる。中で押して外で離したときは閉じない
  const outside = (e) => {
    const r = dialog.getBoundingClientRect();
    return (
      e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    );
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = outside(e);
  });
  dialog.addEventListener('click', (e) => {
    if (pressedOutside && outside(e)) dialog.close();
    pressedOutside = false;
  });
  dialog.append(title, content, actions);
  parent.appendChild(dialog);

  // 開いているダイアログの種類（kind を省くと、どれか開いているか）
  const isDialogOpen = (which) => dialog.open && (which === undefined || kind === which);

  // confirm を渡すと「キャンセル」と並べて置く。開けなかったときは false を返す
  function openDialog(which, heading, body, confirm) {
    if (dialog.open || (hooks && !hooks.check('dialog:open', which))) return false;
    kind = which;
    dialog.dataset.kind = which;
    closeButton.textContent = t(confirm ? 'metaroom.dialog.cancel' : 'metaroom.dialog.close');
    actions.replaceChildren(closeButton, ...(confirm ? [confirm] : []));
    title.textContent = heading;
    content.replaceChildren(body);
    if (document.pointerLockElement) document.exitPointerLock();
    hooks?.emit('dialog:open', which);
    dialog.showModal();
    return true;
  }
  function closeDialog() {
    if (!dialog.open) return;
    dialog.close();
    reset();
  }
  const onDialogClose = (listener) => dialog.addEventListener('close', listener, { once: true });
  function dialogIcon(icon) {
    const element = el('i', `fa-solid fa-${icon}`);
    element.setAttribute('aria-hidden', 'true');
    return element;
  }
  return { element: dialog, isDialogOpen, openDialog, closeDialog, onDialogClose, dialogIcon };
}
