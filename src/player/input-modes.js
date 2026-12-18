// しゃがみ・走りのキーの扱い。hold は押している間だけ、toggle は押すたびに切り替える。設定は input-mode-<名前> に保存する
import { loadPref, savePref } from '../prefs.js';

export const INPUT_MODES = ['hold', 'toggle'];

export function createInputModes(names = ['sneak', 'sprint']) {
  const modes = {};
  const latched = {};
  const wasHeld = {};
  for (const name of names)
    modes[name] = loadPref(`input-mode-${name}`, 'hold', (v) => INPUT_MODES.includes(v), { share: `input-mode-${name}` });
  return {
    mode: (name) => modes[name] ?? 'hold',
    setMode(name, mode) {
      if (!(name in modes) || !INPUT_MODES.includes(mode)) return;
      modes[name] = mode;
      latched[name] = false;
      savePref(`input-mode-${name}`, mode);
    },
    // キーを押しているか（held）から、有効かを返す。毎フレーム 1 回呼ぶ
    read(name, held) {
      const pressed = held && !wasHeld[name];
      wasHeld[name] = held;
      if (modes[name] !== 'toggle') return held;
      if (pressed) latched[name] = !latched[name];
      return Boolean(latched[name]);
    },
    // 切り替えを解除し、押している間だけ有効にする
    reset(name, held) {
      wasHeld[name] = held;
      latched[name] = false;
      return held;
    }
  };
}
