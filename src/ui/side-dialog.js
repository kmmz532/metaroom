// 画面の端に開き、アバターを正面から見ながら操作する画面。背景のドラッグで視点を回せる
import { VIEW } from '../player/view-camera.js';
import { createElement as el } from '../util.js';
import './side-dialog.css';

export function openBesideAvatar({ dialog, title, body, view, rotate }) {
  const { mode } = view.state;
  const onDrag = (dx, dy) => rotate(dx * 0.008, dy * 0.005);
  if (!dialog.openDialog('side-dialog', title, body, null, { onDrag })) return false;
  if (mode !== VIEW.SECOND) view.setMode(VIEW.SECOND);
  dialog.onDialogClose(() => {
    if (mode !== VIEW.SECOND && view.state.mode === VIEW.SECOND) view.setMode(mode);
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
    refresh() {
      const current = value();
      input.value = String(current);
      input.style.setProperty('--fill', `${((Number(input.value) - min) / (max - min)) * 100}%`);
      if (output) output.textContent = format(current);
    }
  };
}
