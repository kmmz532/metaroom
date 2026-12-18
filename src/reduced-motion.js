// 動きを減らす設定。auto は OS の「視差効果を減らす」に従い、reduce・full は OS の設定によらない。
// reducedMotion.matches は matchMedia の結果と同じように読める（揺れ・震え・ちらつきを抑えるか）
import { loadPref, savePref } from './prefs.js';

export const MOTION_MODES = ['auto', 'reduce', 'full'];
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
let mode = loadPref('reduced-motion', 'auto', (v) => MOTION_MODES.includes(v), { share: 'reduced-motion' });

// CSS は html[data-motion="reduce"] で動きを止める
const reflect = () => {
  if (typeof document !== 'undefined') document.documentElement.dataset.motion = reducedMotion.matches ? 'reduce' : 'full';
};
media?.addEventListener?.('change', () => reflect());

export const reducedMotion = {
  get matches() {
    return mode === 'reduce' || (mode === 'auto' && Boolean(media?.matches));
  },
  get mode() {
    return mode;
  },
  setMode(next) {
    if (!MOTION_MODES.includes(next)) return;
    mode = next;
    savePref('reduced-motion', next);
    reflect();
  }
};
reflect();
