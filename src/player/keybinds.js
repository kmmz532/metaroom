// 既定のキー割り当て。[キー, 言語のキー, グループ]
const KEYBINDS = {
  forward: ['KeyW', 'forward', 'move'],
  backward: ['KeyS', 'backward', 'move'],
  left: ['KeyA', 'left', 'move'],
  right: ['KeyD', 'right', 'move'],
  sprint: ['Shift', 'sprint', 'move'],
  sneak: ['KeyC', 'sneak', 'move'],
  crouch: ['Control', 'crouch', 'move'],
  jump: ['Space', 'jump', 'move'],
  sit: ['KeyX', 'sit', 'posture'],
  prone: ['KeyZ', 'prone', 'posture'],
  cycleView: ['KeyV', 'cycleView', 'view'],
  firstView: ['Digit1', 'firstView', 'view'],
  secondView: ['Digit2', 'secondView', 'view'],
  thirdView: ['Digit3', 'thirdView', 'view'],
  photo: ['KeyP', 'photo', 'view'],
  photoAvatar: ['Alt', 'photoAvatar', 'view'],
  brow: ['KeyB', 'brow', 'view'],
  interact: ['KeyE', 'interact', 'action'],
  interactNext: ['KeyQ', 'interactNext', 'action'],
  heldUp: ['KeyI', 'heldUp', 'held'],
  heldDown: ['KeyK', 'heldDown', 'held'],
  heldLeft: ['KeyJ', 'heldLeft', 'held'],
  heldRight: ['KeyL', 'heldRight', 'held'],
  heldTiltLeft: ['KeyU', 'heldTiltLeft', 'held'],
  heldTiltRight: ['KeyO', 'heldTiltRight', 'held']
};

// 既定のキー操作を登録し、取り消す関数の配列を返す。
//   keys: { ID: キー | { key, label, group } | null（登録しない）}。既定にない ID も登録する
//   interaction: false なら「近くの操作」のキーを登録しない
export function registerKeybinds({ host, t, keys, interaction }) {
  const disposers = [];
  const registered = host.registries.of('keybind');
  for (const [id, [key, label, keyGroup]] of Object.entries(KEYBINDS)) {
    if (registered.has(id) || keys[id] === null) continue;
    if (!interaction && keyGroup === 'action') continue;
    // 省略した値は既定のまま
    const custom = typeof keys[id] === 'string' ? { key: keys[id] } : (keys[id] ?? {});
    disposers.push(host.registries.register('keybind', id, {
      key,
      label: t(`metaroom.player.keys.${label}`),
      group: t(`metaroom.player.keys.group.${keyGroup}`),
      ...custom
    }));
  }
  for (const [id, value] of Object.entries(keys))
    if (!(id in KEYBINDS) && value?.key && !registered.has(id))
      disposers.push(host.registries.register('keybind', id, { group: t('metaroom.keys.group.other'), ...value }));
  return disposers;
}
