// 名前を付けて登録するプリセットの保存と、選択・登録・削除の部品（side-dialog.js の画面に置く）
import { loadPref, savePref } from '../prefs.js';
import { createElement as el } from '../util.js';

export const MAX_PRESET_NAME = 20;
const MAX_PRESETS = 20;

// storageKey: 保存する名前（prefs.js）/ valid(value): 保存した値を読み込めるか
// share: ほかのワールドへ引き継ぐときの id（prefs.js）。引き継いだものは、今あるものに加える
// 各プリセットは { id, name, value }（value は JSON にできる値）
export const mergePresets = (current, carried) =>
  [...current, ...carried.filter((p) => !current.some(({ id }) => id === p?.id))].slice(0, MAX_PRESETS);
export function createPresetStore({ storageKey, share, valid = () => true }) {
  let saved = loadPref(storageKey, [], Array.isArray, { share, merge: mergePresets }).filter(
    (p) => typeof p?.id === 'string' && typeof p.name === 'string' && valid(p.value)
  );
  const store = (next) => {
    saved = next;
    savePref(storageKey, saved);
  };
  return {
    list: () => saved,
    full: () => saved.length >= MAX_PRESETS,
    // id が null なら新しく加える。登録したプリセットを返す
    save({ id = null, name, value }) {
      const preset = {
        id: id ?? `${Date.now().toString(36)}-${saved.length}`,
        name: name.slice(0, MAX_PRESET_NAME),
        value
      };
      store(id === null ? [...saved, preset] : saved.map((p) => (p.id === id ? preset : p)));
      return preset;
    },
    remove: (id) => store(saved.filter((p) => p.id !== id))
  };
}

// 数が変わる選択肢 items(): [{ label, pressed, run }]。変わったときだけ作り直し、フォーカスを保つ。表示を更新する関数を返す
export function bindChoices(group, items) {
  let shown = '';
  return () => {
    const list = items();
    const labels = JSON.stringify(list.map(({ label }) => label));
    if (labels !== shown) {
      shown = labels;
      group.replaceChildren(
        ...list.map(({ label }, i) => {
          const element = el('button', '', { type: 'button', textContent: label });
          element.addEventListener('click', () => items()[i].run());
          return element;
        })
      );
    }
    for (const [i, { pressed }] of list.entries()) group.children[i].setAttribute('aria-pressed', String(pressed));
  };
}

// store: createPresetStore の戻り値 / draft: 編集中の { id, name }（id は元のプリセット。なければ null）
// value(): 登録する値 / onLoad(value): 選んだプリセットの値。「新規」では null / defaultName(number): 名前を省いたときの名前
export function createPresetEditor({ t, store, draft, value, onLoad, defaultName, showToast = () => {} }) {
  const text = (key, params) => t(`metaroom.presets.${key}`, params);
  const element = el('div', 'side-dialog-row');
  const group = el('div', 'side-dialog-choices');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', text('title'));
  const form = el('div', 'side-dialog-presets');
  const name = el('input', '', { type: 'text', maxLength: MAX_PRESET_NAME, placeholder: text('name') });
  name.setAttribute('aria-label', text('name'));
  const save = el('button', 'btn', { type: 'button', textContent: text('save') });
  const remove = el('button', 'btn', { type: 'button', textContent: text('remove') });
  form.append(name, save, remove);
  element.append(el('span', '', { textContent: text('title') }), group, form);

  function load(preset) {
    draft.id = preset?.id ?? null;
    draft.name = preset?.name ?? '';
    onLoad(preset?.value ?? null);
    refresh();
  }
  const refreshChoices = bindChoices(group, () => [
    ...store.list().map((preset) => ({
      label: preset.name,
      pressed: preset.id === draft.id,
      run: () => load(preset)
    })),
    { label: text('new'), pressed: draft.id === null, run: () => load(null) }
  ]);
  function refresh() {
    refreshChoices();
    if (name.value !== draft.name) name.value = draft.name;
    save.disabled = draft.id === null && store.full();
    remove.disabled = draft.id === null;
  }
  name.addEventListener('input', () => {
    draft.name = name.value;
  });
  save.addEventListener('click', () => {
    const preset = store.save({
      id: draft.id,
      name: draft.name.trim() || defaultName(store.list().length + 1),
      value: value()
    });
    draft.id = preset.id;
    draft.name = preset.name;
    showToast(text('saved', { name: preset.name }));
    refresh();
  });
  remove.addEventListener('click', () => {
    store.remove(draft.id);
    draft.id = null;
    refresh();
  });
  return { element, refresh };
}
