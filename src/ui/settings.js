import { keyLabel } from '../input/key-bindings.js';
import { createElement as el } from '../util.js';

// 項目の見出しと補足。補足は見出しの横のアイコンのツールチップに出し、タップすると見出しの下に開閉する
export function settingText(item) {
  const text = el('span');
  const title = el('strong', '', { textContent: item.label });
  text.append(title);
  if (item.note) {
    const note = el('small', 'setting-note', { textContent: item.note, hidden: true });
    const info = el('span', 'setting-info', { title: item.note, tabIndex: 0, role: 'button' });
    info.setAttribute('aria-label', item.note);
    info.setAttribute('aria-expanded', 'false');
    info.innerHTML = '<i class="fa-solid fa-circle-info" aria-hidden="true"></i>';
    const toggle = (event) => {
      // 行は label のため、アイコンを押しても入力欄を切り替えない
      event.preventDefault();
      event.stopPropagation();
      note.hidden = !note.hidden;
      info.setAttribute('aria-expanded', String(!note.hidden));
    };
    info.addEventListener('click', toggle);
    info.addEventListener('keydown', (event) => (event.key === 'Enter' || event.key === ' ') && toggle(event));
    title.append(info);
    text.append(note);
  }
  return text;
}

// 1行分の入力欄を作る。type: toggle（スイッチ）、range（スライダー）、select（選択肢）。
// value は開くたびと定期的に読み直す。refreshers に画面へ反映する関数を加える
export function buildSettingRow(item, refreshers) {
  const row = el('label');
  let control;
  if (item.type === 'toggle') {
    control = el('input', '', { type: 'checkbox', role: 'switch' });
    control.addEventListener('change', () => {
      item.set(control.checked);
      control.checked = item.value();
    });
    refreshers.push(() => {
      control.checked = item.value();
    });
  } else if (item.type === 'text') {
    control=el('input','',{type:'text',maxLength:item.maxLength??64,placeholder:item.placeholder??''});
    control.addEventListener('change',()=>{item.set(control.value);control.value=item.value();});
    control.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();control.blur();}});
    refreshers.push(()=>{if(document.activeElement!==control)control.value=item.value();});
  } else if (item.type === 'select') {
    control = el('select');
    for (const [value, label] of Object.entries(item.options)) {
      control.append(el('option', '', { value, textContent: label }));
    }
    control.addEventListener('change', () => item.set(control.value));
    refreshers.push(() => {
      control.value = item.value();
    });
  } else if (item.type === 'range') {
    control = el('span');
    const input = el('input', '', { type: 'range', min: item.min, max: item.max, step: item.step });
    const output = el('output');
    const format = item.format ?? String;
    const show = () => {
      output.textContent = format(Number(input.value));
      input.style.setProperty('--fill', ((input.value - item.min) / (item.max - item.min)) * 100 + '%');
    };
    input.addEventListener('input', () => {
      item.set(Number(input.value));
      show();
    });
    if (item.commit) input.addEventListener('change', item.commit);
    // スライダーを操作している間は、定期的な読み直しで値を戻さない
    refreshers.push(() => {
      if (document.activeElement === input) return;
      input.value = item.value();
      show();
    });
    control.append(input, output);
  } else if (item.type === 'button') {
    control = el('button', 'btn', { type: 'button', textContent: item.button });
    control.addEventListener('click', item.run);
    if(item.disabled)refreshers.push(()=>{control.disabled=Boolean(item.disabled());});
  } else {
    throw new Error(`unknown setting type: ${item.type}`);
  }
  row.append(settingText(item), control);
  return row;
}

// 設定画面。左のサイドバーで節を選び、右に内容を出す。
// sections() は開くたびに呼ぶ。節は { id, label, icon?, items?（配列か、開くたびに呼ぶ関数） | build?(context) }。
export function createSettings({
  sections,
  openDialog,
  onDialogClose,
  t,
  refreshMs = 500,
  iconClass = (icon) => 'fa-solid fa-' + icon
}) {
  let current = null;
  function open() {
    const list = sections();
    const layout = el('div', 'settings');
    const nav = el('nav');
    nav.setAttribute('aria-label', t('metaroom.settings.sections'));
    const body = el('section');
    const refreshers = [];
    const navButtons = new Map();
    const show = (id) => {
      const section = list.find((s) => s.id === id) || list[0];
      if (!section) { current = null; return; }
      current = section.id;
      for (const [sid, button] of navButtons) button.setAttribute('aria-current', String(sid === section.id));
      refreshers.length = 0;
      let content;
      if (section.items) {
        content = document.createDocumentFragment();
        for (const item of typeof section.items === 'function' ? section.items() : section.items)
          content.append(buildSettingRow(item, refreshers));
      } else {
        content = section.build({ refreshers, onDialogClose });
      }
      body.replaceChildren(el('h3', '', { textContent: section.label }), content);
      for (const refresh of refreshers) refresh();
    };
    for (const section of list) {
      const button = el('button', '', { type: 'button' });
      if (section.icon) {
        const icon = el('i', iconClass(section.icon));
        icon.setAttribute('aria-hidden', 'true');
        button.append(icon);
      }
      button.append(el('span', '', { textContent: section.label }));
      button.addEventListener('click', () => show(section.id));
      navButtons.set(section.id, button);
      nav.append(button);
    }
    layout.append(nav, body);
    show(current);
    // 切り替えが後から反映される設定に追従する
    const timer = setInterval(() => {
      for (const refresh of refreshers) refresh();
    }, refreshMs);
    if (openDialog('settings', t('metaroom.settings.title'), layout)) onDialogClose(() => clearInterval(timer));
    else clearInterval(timer);
  }
  return { open, show: (id) => (current = id) };
}

// キー設定の内容。キーの枠を押してから、割り当てるキーを押す。
// groups は [[見出し, [操作名…]]…]、labels は操作名 → 表示名
export function buildKeyBindingEditor({
  keyBindings,
  defaults,
  groups,
  labels,
  keyLabel,
  bindableKey,
  onDialogClose,
  showToast,
  t
}) {
  const { bindings, setBinding, resetBindings } = keyBindings;
  const fragment = document.createDocumentFragment();
  const caps = new Map();
  let waiting = null;
  const render = () => {
    for (const [action, cap] of caps) {
      const isWaiting = action === waiting;
      cap.textContent = isWaiting ? t('metaroom.keys.waiting') : keyLabel(bindings[action]);
      cap.setAttribute('aria-pressed', String(isWaiting));
      cap.toggleAttribute('data-changed', bindings[action] !== defaults[action]);
    }
  };
  const stopWaiting = () => {
    waiting = null;
    window.removeEventListener('keydown', onKey, true);
    render();
  };
  // ダイアログの Esc（閉じる）より先に受け取る
  function onKey(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Escape') return stopWaiting();
    const key = bindableKey(e.code);
    if (!key) {
      showToast(t('metaroom.keys.unbindable'));
      return;
    }
    const swapped = setBinding(waiting, key);
    if (swapped) showToast(t('metaroom.keys.swapped', { label: labels[swapped], key: keyLabel(bindings[swapped]) }));
    stopWaiting();
  }
  onDialogClose(stopWaiting);

  const grouped = new Set(groups.flatMap(([, actions]) => actions));
  const rest = Object.keys(labels).filter((action) => !grouped.has(action));
  for (const [title, actions] of [...groups, [t('metaroom.keys.other'), rest]]) {
    if (!actions.length) continue;
    fragment.append(el('h4', '', { textContent: title }));
    for (const action of actions) {
      const row = el('div');
      const cap = el('button', 'key-bind', { type: 'button' });
      cap.setAttribute('aria-label', t('metaroom.keys.change', { label: labels[action] }));
      cap.addEventListener('click', () => {
        if (waiting === action) return stopWaiting();
        if (!waiting) window.addEventListener('keydown', onKey, true);
        waiting = action;
        render();
      });
      caps.set(action, cap);
      row.append(el('strong', '', { textContent: labels[action] }), cap);
      fragment.append(row);
    }
  }
  const reset = el('button', 'btn', { type: 'button', textContent: t('metaroom.keys.reset') });
  reset.addEventListener('click', () => {
    resetBindings();
    stopWaiting();
  });
  fragment.append(reset);
  render();
  return fragment;
}

// createControls の割り当てを編集する「キー設定」の内容
export function buildControlsEditor(controls, { onDialogClose, showToast, t }) {
  const all = controls.groups();
  // グループのない操作は「その他」に並べる
  const groups = all.filter(([name]) => name);
  const labels = Object.fromEntries(all.flatMap(([, ids]) => ids).map((id) => [id, controls.label(id)]));
  return buildKeyBindingEditor({
    keyBindings: controls,
    defaults: controls.defaults,
    groups,
    labels,
    keyLabel,
    bindableKey: controls.bindableKey,
    onDialogClose,
    showToast,
    t
  });
}
