// 標準アバターのカスタマイズの画面。画面の端に開き、アバターを正面から見ながら変更する。
// 背景のドラッグで視点を回せる。変更はその場で反映・保存する
import { createColorWheel } from './color-wheel.js';
import { wornZones } from './model.js';
import { createElement as el } from '../../util.js';
import { openBesideAvatar } from '../../ui/side-dialog.js';

export function openCustomizeDialog({ dialog, t, avatar, view, rotate, target }) {
  const customization = avatar.customization;
  if (!customization) return false;
  const { definition } = customization;
  const text = (key) => t(`avatarCustomize.${key}`);
  const label = (type, item) => item.label ?? text(`${type}.${item.id}`);
  const body = el('div', 'side-dialog');
  const outfit = el('div', 'side-dialog-panel');
  const colors = el('div', 'side-dialog-panel');
  const refreshers = [];
  let selected = definition.zones[0];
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
    return button;
  }
  function addRow(heading) {
    const row = el('div', 'side-dialog-row');
    const group = el('div', 'side-dialog-choices');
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
            // 「色」では、選んだ服の色から調整できるようにする
            const used = definition.zones.filter(({ nodes }) => nodes?.some((name) => option.nodes?.includes(name)));
            // ほかの服や靴下と共通の色より、この種類の服だけの色を優先する
            const group = choice.options.flatMap(({ nodes = [] }) => nodes);
            const zone = used.find(({ nodes }) => nodes.every((name) => group.includes(name))) ?? used[0];
            if (zone) selected = zone;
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
  // 着けている物の色だけを並べる。着けていない物の色は、選んでも見た目が変わらない
  const colorOf = (zone) => customization.value.colors[zone.id] ?? zone.color;
  const wheel = createColorWheel({
    labels: { hue: text('hue'), tone: text('tone'), code: text('code') },
    onInput: (color) =>
      change((value) => {
        value.colors[selected.id] = color;
      })
  });
  const zones = el('div', 'avatar-customize-zones');
  let worn = [];
  let edited = null;
  refreshers.push(() => {
    worn = wornZones(definition, customization.value);
    if (!worn.includes(selected)) selected = worn[0] ?? definition.zones[0];
    if (edited !== selected) wheel.set(colorOf(selected));
    edited = selected;
  });
  for (const zone of definition.zones) {
    const chip = el('span', 'avatar-customize-chip');
    const button = addButton(
      zones,
      [chip, label('zone', zone)],
      () => {
        selected = zone;
        refresh();
      },
      () => zone === selected
    );
    refreshers.push(() => {
      button.hidden = !worn.includes(zone);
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
  const tabs = el('div', 'side-dialog-tabs');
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
  const actions = el('div', 'side-dialog-choices');
  actions.append(resetAll);
  const exportSource = () => customization.sourceFiles?.find(({ name }) => /\.vrm$/i.test(name))?.blob;
  if (exportSource()) {
    const save = el('button', 'btn', { type: 'button', textContent: text('export') });
    const status = el('div');
    status.setAttribute('role', 'status');
    save.addEventListener('click', async () => {
      if (avatar.customization?.definition !== definition) return;
      const source = exportSource();
      if (!source) return;
      const value = customization.value;
      const name = avatar.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'avatar';
      save.disabled = true;
      status.textContent = text('exportBusy');
      try {
        const { exportCustomizedVrm } = await import('./vrm-export.js');
        const file = await exportCustomizedVrm(await source.arrayBuffer(), value);
        const link = el('a', '', { href: URL.createObjectURL(file), download: `${name}.vrm` });
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 2000);
        status.textContent = '';
      } catch (error) {
        console.warn('VRM export failed', error);
        status.textContent = text('exportFailed');
      } finally {
        save.disabled = false;
      }
    });
    actions.append(save, status);
  }
  body.append(tabs, colors, outfit, actions);
  refresh();

  const title=t('avatarCustomize.title', { name: avatar.name });
  if(!view)return dialog.openDialog('avatar-customize',title,body);
  return openBesideAvatar({ dialog, t, title, body, view, rotate, target });
}
