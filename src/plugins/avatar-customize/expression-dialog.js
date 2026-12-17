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
import { openBesideAvatar } from './side-dialog.js';

const GROUPS = ['eyes', 'brows', 'mouth', 'whole'];

export function openExpressionDialog({ dialog, t, view, rotate, save }) {
  const text = (key) => t(`avatarCustomize.${key}`);
  const items = adjustableExpressions();
  const body = el('div', 'avatar-customize');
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
  for (const group of GROUPS) {
    const members = items.filter((item) => item.group === group);
    if (members.length === 0) continue;
    const section = el('div', 'avatar-customize-row');
    section.append(el('span', '', { textContent: text(`expressionGroup.${group}`) }));
    for (const { id } of members) {
      const row = el('label', 'avatar-customize-slider');
      const input = el('input', '', { type: 'range', min: '0', max: '100', step: '1' });
      input.addEventListener('input', () => change({ ...getCustomExpression(), [id]: Number(input.value) / 100 }));
      refreshers.push(() => {
        input.value = String(Math.round((getCustomExpression()[id] ?? 0) * 100));
        input.style.setProperty('--fill', `${input.value}%`);
      });
      row.append(el('span', '', { textContent: text(`expression.${id}`) }), input);
      section.append(row);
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
  if (!openBesideAvatar({ dialog, title: text('expressionTitle'), body, view, rotate })) return false;
  if (getActiveExpression() !== CUSTOM_EXPRESSION) setExpression(CUSTOM_EXPRESSION);
  return true;
}
