// キーの割り当ての共通部品。DOM には依存しない。割り当ての管理は controls.js の createControls が行う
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
