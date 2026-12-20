// 表情のカスタマイズの画面。目・眉・口などの強さをスライダーで調節する。変更はその場で反映・保存する
import {
  adjustableExpressions,
  CUSTOM_EXPRESSION,
  getActiveExpression,
  getCustomExpression,
  setCustomExpression,
  setExpression
} from '@metaroom/avatar/avatar-expression-state.js';
import { createElement as el } from '../../util.js';
import { createPresetEditor } from '../../ui/presets.js';
import { createSlider, openBesideAvatar } from '../../ui/side-dialog.js';

const GROUPS = ['eyes', 'brows', 'mouth', 'complexion', 'accents', 'whole'];

// store: プリセットの保存先（ui/presets.js の createPresetStore）/ draft: 選んでいるプリセット { id, name }
export function openExpressionDialog({ dialog, t, view, rotate, save, store, draft, showToast }) {
  const text = (key) => t(`expressionCustomize.${key}`);
  const items = adjustableExpressions();
  const body = el('div', 'side-dialog');
  const refreshers = [];
  const refresh = () => {
    for (const update of refreshers) update();
  };
  function change(weights) {
    setCustomExpression(weights);
    if (getActiveExpression() !== CUSTOM_EXPRESSION) setExpression(CUSTOM_EXPRESSION);
    save(getCustomExpression());
    refresh();
  }
  const presetEditor = createPresetEditor({
    t,
    store,
    draft,
    value: getCustomExpression,
    onLoad: (value) => change(value ?? {}),
    defaultName: (number) => text('defaultName', { number }),
    showToast
  });
  refreshers.push(presetEditor.refresh);
  body.append(presetEditor.element);
  for (const group of GROUPS) {
    const members = items.filter((item) => item.group === group);
    if (members.length === 0) continue;
    const section = el('div', 'side-dialog-row');
    section.append(el('span', '', { textContent: text(`group.${group}`) }));
    for (const { id } of members) {
      const slider = createSlider({
        label: text(`part.${id}`),
        min: 0,
        max: 100,
        value: () => Math.round((getCustomExpression()[id] ?? 0) * 100),
        onInput: (value) => change({ ...getCustomExpression(), [id]: value / 100 })
      });
      refreshers.push(slider.refresh);
      section.append(slider.element);
    }
    body.append(section);
  }
  const reset = el('button', 'btn', { type: 'button', textContent: text('resetAll') });
  reset.addEventListener('click', () => change({}));
  refreshers.push(() => {
    reset.disabled = Object.keys(getCustomExpression()).length === 0;
  });
  body.append(reset);
  refresh();
  if (!openBesideAvatar({ dialog, t, title: text('title'), body, view, rotate, part: 'face' })) return false;
  if (getActiveExpression() !== CUSTOM_EXPRESSION) setExpression(CUSTOM_EXPRESSION);
  return true;
}
