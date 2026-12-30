// 標準アバターを選ぶ画面。画面の端に開き、選んだアバターを正面から見て確認する
import { createElement as el } from '../../util.js';
import { openBesideAvatar } from '../../ui/side-dialog.js';
import { hideOccluders } from '../avatar-customize/occluders.js';

// choices: 標準アバターの id / first: 初めて訪れたときか
export function openPickerDialog({ dialog, t, avatar, view, rotate, choices, first }) {
  const text = (key, params) => t(`avatarPicker.${key}`, params);
  const body = el('div', 'side-dialog');
  const row = el('div', 'side-dialog-row');
  const group = el('div', 'side-dialog-choices');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', text('choices'));
  const status = el('small');
  status.setAttribute('role', 'status');
  const buttons = new Map();
  let picked = avatar.choice;
  let choosing = false; // この画面で選び直したか

  const show = (key) => {
    status.textContent = key ? text(key, { name: avatar.defaultName(picked) }) : '';
    for (const [id, button] of buttons) button.setAttribute('aria-pressed', String(id === picked));
  };
  async function pick(id) {
    picked = id;
    choosing = true;
    show('loading');
    const done = await avatar.choose(id);
    // 待つ間に別のアバターを選んだときは、そちらの結果を表示する
    if (picked === id) show(done ? null : 'failed');
  }
  for (const id of choices) {
    const button = el('button', '', { type: 'button', textContent: avatar.defaultName(id) });
    button.addEventListener('click', () => pick(id));
    buttons.set(id, button);
    group.append(button);
  }
  row.append(el('span', '', { textContent: text('choices') }), group, status);
  body.append(row);
  if (first) body.append(el('small', '', { textContent: text('later') }));

  const opened = openBesideAvatar({
    dialog, t, title: text('title'), body, view, rotate,
    closeLabel: first ? text('start') : null
  });
  if (!opened) return false;
  const occluders = view.camera && hideOccluders({ camera: view.camera, target: () => avatar.root });
  dialog.onDialogClose(() => occluders?.dispose());
  show(null);
  if (first) {
    // 選び直さずに閉じたときも、表示中のアバターを選んだものとして保存する
    dialog.onDialogClose(() => avatar.choose(picked));
    // 最初のアバターは、画面を開いた時点では読み込み中のことがある
    const showInitial = () => {
      if (choosing) clearInterval(timer);
      else if (avatar.isLoading()) show('loading');
      else {
        clearInterval(timer);
        show(avatar.modelId === picked ? null : 'failed');
      }
    };
    const timer = setInterval(showInitial, 200);
    dialog.onDialogClose(() => clearInterval(timer));
    showInitial();
  }
  return true;
}
