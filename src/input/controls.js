// 操作（command）とキー割り当て（keybind）をレジストリから集める。
// keybind の値は { key, label, group? }。同じ ID の command を、そのキーで実行する。
// command の値は関数か { run }。キー以外（ゲームコントローラー・メニューなど）からも ID で呼ぶ。
// 保存した割り当ての重複や使えないキーは、初期キーか空いているキーに置き換える（key-bindings.js の resolveBindings）
import { bindableKey, KEY_OPTIONS, keyLabel, matchesBinding, resolveBindings } from './key-bindings.js';
import { carryValue } from '../carry.js';

// 操作を ID で実行する。commands は登録先 command（registries.of('command') か context.registry('command')）
export function runCommand(commands, id) {
  const command = commands.get(id);
  if (typeof command === 'function') command();
  else command?.run?.();
  return Boolean(command);
}

export function createControls({
  registries,
  hooks,
  load = () => ({}),
  save = () => {},
  onChange = () => {},
  options = KEY_OPTIONS
}) {
  const keybinds = registries.of('keybind');
  const order = [];
  const bindings = {};
  const defaults = {};
  let saved = load() || {};
  // ほかのワールドへは、初期キーから変えた割り当てだけを引き継ぐ
  const carried = carryValue('key-bindings', () => {
    const custom = Object.entries(bindings).filter(([id, key]) => key !== defaults[id]);
    return custom.length ? Object.fromEntries(custom) : undefined;
  });
  if (carried !== null && typeof carried === 'object' && !Array.isArray(carried)) {
    saved = { ...saved, ...carried };
    save(saved);
  }
  const keybindIds = () => order.filter((id) => keybinds.has(id));
  function rebuild() {
    for (const key of Object.keys(defaults)) delete defaults[key];
    for (const id of keybindIds()) defaults[id] = keybinds.get(id).key;
    const resolved = resolveBindings(defaults, { ...saved, ...bindings }, options);
    for (const key of Object.keys(bindings)) delete bindings[key];
    Object.assign(bindings, resolved);
  }
  function changed() {
    // 今は読み込まれていないプラグインの割り当ても残す
    saved = { ...saved, ...bindings };
    save(saved);
    onChange(bindings);
  }
  for (const [id] of keybinds.entries()) order.push(id);
  rebuild();
  hooks?.on('registry:keybind', ({ action, id }) => {
    if (action === 'add' && !order.includes(id)) order.push(id);
    rebuild();
    onChange(bindings);
  });

  return {
    bindings,
    defaults,
    label: (id) => keybinds.get(id)?.label ?? id,
    keyLabel: (id) => keyLabel(bindings[id] ?? ''),
    // 設定画面での並び。[グループ名, [ID...]] の配列（登録順）
    groups() {
      const groups = new Map();
      for (const id of keybindIds()) {
        const group = keybinds.get(id).group ?? '';
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(id);
      }
      return [...groups];
    },
    setBinding(id, key) {
      const other = Object.keys(bindings).find((name) => name !== id && bindings[name] === key);
      if (other) bindings[other] = bindings[id];
      bindings[id] = key;
      changed();
      return other;
    },
    resetBindings() {
      saved = {};
      Object.assign(bindings, defaults);
      changed();
    },
    // 押されたキーの操作を実行し、その ID を返す。allow(id) が false なら実行しない
    dispatch(e, allow = () => true) {
      const id = Object.keys(bindings).find(
        (name) => matchesBinding(e.code, bindings[name]) && registries.of('command').has(name)
      );
      if (!id || !allow(id)) return null;
      e.preventDefault?.();
      runCommand(registries.of('command'), id);
      return id;
    },
    run: (id) => runCommand(registries.of('command'), id),
    bindableKey: (code) => bindableKey(code, options)
  };
}

// 画面上のキー表記を今の割り当てに合わせる。
// data-binding="ID" の要素は文字をキー名に、data-shortcut="ID" の要素は title を「data-shortcut-label [キー]」にする
export function updateKeyHints(controls, root = globalThis.document) {
  for (const hint of root.querySelectorAll('[data-binding]'))
    hint.textContent = controls.keyLabel(hint.dataset.binding);
  for (const el of root.querySelectorAll('[data-shortcut]')) {
    el.title = `${el.dataset.shortcutLabel} [${controls.keyLabel(el.dataset.shortcut)}]`;
  }
}
