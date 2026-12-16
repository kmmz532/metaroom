// 標準アバターのカスタマイズの画面。画面の端に開き、アバターを正面から見ながら変更する。
// 背景のドラッグで視点を回せる。変更はその場で反映・保存する
import { createColorWheel } from './color-wheel.js';
import { createElement as el } from '../../util.js';
import { VIEW } from '../../player/view-camera.js';

export function openCustomizeDialog({ dialog, t, avatar, view, rotate }) {
  const customization = avatar.customization;
  if (!customization) return false;
  const { definition } = customization;
  const text = (key) => t(`avatarCustomize.${key}`);
  const label = (type, item) => item.label ?? text(`${type}.${item.id}`);
  const body = el('div', 'avatar-customize');
  const outfit = el('div', 'avatar-customize-panel');
  const colors = el('div', 'avatar-customize-panel');
  const refreshers = [];
  const refresh = () => {
    for (const update of refreshers) update();
  };
  // 開いている間に別のアバターへ変わったときは、何もしない
  function change(edit) {
    if (avatar.customization?.definition !== definition) return;
    const { value } = customization;
    const next = { colors: { ...value.colors }, choices: { ...value.choices }, hidden: [...value.hidden] };
    edit(next);
    customization.set(next);
    refresh();
  }
  // 押した状態を持つボタン
  function addButton(group, content, run, pressed) {
    const button = el('button', '', { type: 'button' });
    button.append(...content);
    button.addEventListener('click', run);
    refreshers.push(() => button.setAttribute('aria-pressed', String(pressed())));
    group.append(button);
  }
  function addRow(heading) {
    const row = el('div', 'avatar-customize-row');
    const group = el('div', 'avatar-customize-choices');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', heading);
    row.append(el('span', '', { textContent: heading }), group);
    outfit.append(row);
    return group;
  }

  for (const choice of definition.choices) {
    const group = addRow(label('choice', choice));
    for (const option of choice.options)
      addButton(
        group,
        [label('option', option)],
        () =>
          change((value) => {
            value.choices[choice.id] = option.id;
          }),
        () => (customization.value.choices[choice.id] ?? choice.value) === option.id
      );
  }
  if (definition.toggles.length > 0) {
    const group = addRow(text('parts'));
    for (const toggle of definition.toggles)
      addButton(
        group,
        [toggle.label ?? t(`metaroom.avatar.part.${toggle.id}`)],
        () =>
          change((value) => {
            const rest = value.hidden.filter((id) => id !== toggle.id);
            value.hidden = rest.length < value.hidden.length ? rest : [...rest, toggle.id];
          }),
        () => !customization.value.hidden.includes(toggle.id)
      );
  }

  // ---- 色 ----
  let selected = definition.zones[0];
  const colorOf = (zone) => customization.value.colors[zone.id] ?? zone.color;
  const wheel = createColorWheel({
    labels: { hue: text('hue'), tone: text('tone'), code: text('code') },
    onInput: (color) =>
      change((value) => {
        value.colors[selected.id] = color;
      })
  });
  const zones = el('div', 'avatar-customize-zones');
  for (const zone of definition.zones) {
    const chip = el('span', 'avatar-customize-chip');
    addButton(
      zones,
      [chip, label('zone', zone)],
      () => {
        selected = zone;
        wheel.set(colorOf(zone));
        refresh();
      },
      () => zone === selected
    );
    refreshers.push(() => {
      chip.style.background = colorOf(zone);
    });
  }
  function resetButton(key, edit) {
    const button = el('button', 'btn', { type: 'button', textContent: text(key) });
    button.addEventListener('click', () => {
      change(edit);
      wheel.set(colorOf(selected));
    });
    return button;
  }
  const resetColor = resetButton('resetColor', (value) => {
    delete value.colors[selected.id];
  });
  const resetAll = resetButton('resetAll', (value) => {
    Object.assign(value, { colors: {}, choices: {}, hidden: [] });
  });
  refreshers.push(() => {
    const { value } = customization;
    resetColor.disabled = !value.colors[selected.id];
    resetAll.disabled =
      Object.keys(value.colors).length + Object.keys(value.choices).length + value.hidden.length === 0;
  });
  wheel.element.append(resetColor);
  colors.append(zones, wheel.element);

  // ---- 「服装」と「色」の切り替え ----
  const tabs = el('div', 'avatar-customize-tabs');
  let shown = colors;
  for (const [key, panel] of [
    ['tab.colors', colors],
    ['tab.outfit', outfit]
  ]) {
    addButton(
      tabs,
      [text(key)],
      () => {
        shown = panel;
        refresh();
      },
      () => shown === panel
    );
    refreshers.push(() => {
      panel.hidden = shown !== panel;
    });
  }
  body.append(tabs, colors, outfit, resetAll);
  wheel.set(colorOf(selected));
  refresh();

  const { mode } = view.state;
  const title = t('avatarCustomize.title', { name: avatar.name });
  const onDrag = (dx, dy) => rotate(dx * 0.008, dy * 0.005);
  if (!dialog.openDialog('avatar-customize', title, body, null, { onDrag })) return false;
  if (mode !== VIEW.SECOND) view.setMode(VIEW.SECOND);
  dialog.onDialogClose(() => {
    if (mode !== VIEW.SECOND && view.state.mode === VIEW.SECOND) view.setMode(mode);
  });
  return true;
}
