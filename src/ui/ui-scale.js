// UI の大きさ。CSS の変数 --ui-scale に倍率を入れる。設定は ui-scale に保存する
import { loadPref, savePref } from '../prefs.js';

export const UI_SCALES = [0.85, 1, 1.15, 1.3];
let scale = loadPref('ui-scale', 1, (v) => UI_SCALES.includes(v), { share: 'ui-scale' });
let factor = 1; // 設定とは別に掛ける倍率（VR のパネルなど）
const apply = () => document.documentElement.style.setProperty('--ui-scale', String(scale * factor));

export const uiScale = {
  get value() {
    return scale;
  },
  set(next) {
    next = Number(next);
    if (!UI_SCALES.includes(next)) return;
    scale = next;
    savePref('ui-scale', next);
    apply();
  },
  // 設定を変えずに、一時的に拡大する
  magnify(value) {
    if (factor === value) return;
    factor = value;
    apply();
  },
  apply
};
