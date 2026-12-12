// キーの割り当て。操作ごとの初期キーを受け取り、保存した割り当てを読み込んで重複を解消する。
// DOM には依存しない。保存先は load / save で渡す
export const KEY_OPTIONS = [
  'Control',
  'Shift',
  'Alt',
  'Space',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => `Key${letter}`),
  ...'1234567890'.split('').map((digit) => `Digit${digit}`)
];
export const keyLabel = (code) => (code === 'Control' ? 'Ctrl' : code.replace(/^(Key|Digit)/, ''));
// 左右の Ctrl などは区別しない
export const matchesBinding = (code, binding) =>
  code === binding || code === `${binding}Left` || code === `${binding}Right`;
// 押されたキーを、割り当てに使う名前へ直す。使えないキーは null
export function bindableKey(code, options = KEY_OPTIONS) {
  const key = code.replace(/(Left|Right)$/, '');
  return options.includes(key) ? key : null;
}

// 保存した割り当てのうち使えるものを残し、使えないキーや重複は、初期キーか空いているキーに置き換える
export function resolveBindings(defaults, saved = {}, options = KEY_OPTIONS) {
  const assigned = {};
  const used = () => Object.values(assigned);
  for (const action of Object.keys(defaults)) {
    if (options.includes(saved[action]) && !used().includes(saved[action])) assigned[action] = saved[action];
  }
  for (const action of Object.keys(defaults)) {
    assigned[action] ??= [defaults[action], ...options].find((code) => !used().includes(code));
  }
  return assigned;
}

// defaults: { 操作: 初期キー } / load(): 保存した割り当て / save(bindings) / onChange(bindings)
// bindings は同じオブジェクトを書き換えるため、受け取った側はそのまま最新の割り当てを読める
export function createKeyBindings({
  defaults,
  load = () => ({}),
  save = () => {},
  onChange = () => {},
  options = KEY_OPTIONS
}) {
  const bindings = resolveBindings(defaults, load() || {}, options);
  const changed = () => {
    save(bindings);
    onChange(bindings);
  };
  return {
    bindings,
    // 操作にキーを割り当てる。ほかの操作に使っていたキーなら入れ替え、入れ替えた操作を返す
    setBinding(action, key) {
      const other = Object.keys(bindings).find((name) => name !== action && bindings[name] === key);
      if (other) bindings[other] = bindings[action];
      bindings[action] = key;
      changed();
      return other;
    },
    resetBindings() {
      Object.assign(bindings, defaults);
      changed();
    }
  };
}
