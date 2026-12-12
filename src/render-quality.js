// 描画の解像度（画質）。高いほどくっきりするが、GPU の負荷が上がる。設定は render-quality に保存する
import { loadPref, savePref } from './prefs.js';

export const RENDER_QUALITY_LEVELS = ['low', 'standard', 'high'];
const ratioOf = (quality, dpr) =>
  ({ low: Math.min(dpr, 1) * 0.75, standard: Math.min(dpr, 2), high: Math.min(dpr, 3) })[quality];

export function createRenderQuality(renderer) {
  const state = { quality: loadPref('render-quality', 'standard', (v) => RENDER_QUALITY_LEVELS.includes(v)) };
  const apply = () => renderer.setPixelRatio(ratioOf(state.quality, devicePixelRatio || 1));
  apply();
  return {
    state,
    apply,
    set(quality) {
      state.quality = quality;
      savePref('render-quality', quality);
      apply();
    }
  };
}
