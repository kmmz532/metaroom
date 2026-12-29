// 映像の設定（描画距離・最大フレームレート・オンデマンド描画・明るさ）と、設定画面の「映像」の項目。
// 値はブラウザーに保存する。onChange は、描画ループを再開する必要があるときに呼ぶ
import { loadPref, savePref } from './prefs.js';
import { RENDER_QUALITY_LEVELS } from './render-quality.js';

export function createGraphicsSettings({ renderer, camera, quality, hooks, t, onChange, viewDistance = 30 }) {
  // 描画距離（カメラから何 m 先まで描くか）。部屋の標準の距離に、設定（render-distance に保存する）の倍率を掛ける
  const RENDER_DISTANCES = { near: 0.5, standard: 1, far: 2, max: 4 };
  const renderDistance = {
    value: loadPref('render-distance', 'standard', (v) => Object.hasOwn(RENDER_DISTANCES, v), { share: 'render-distance' }),
    set(v) {
      if (!Object.hasOwn(RENDER_DISTANCES, v)) return;
      this.value = v;
      savePref('render-distance', v);
      this.apply();
    },
    // 今いる部屋の標準の距離。部屋に指定がなければ、アプリの標準（viewDistance）を使う
    standard: viewDistance,
    apply(standard = this.standard) {
      this.standard = standard;
      const far = standard * RENDER_DISTANCES[this.value];
      if (camera.far === far) return;
      camera.far = far;
      camera.updateProjectionMatrix();
    },
    useRoom(room) {
      this.apply(room?.viewDistance ?? viewDistance);
    }
  };
  renderDistance.apply();
  // 最大フレームレート。auto は画面の動きに合わせて間引き、unlimited は間引かない
  const FRAME_RATES = ['auto', '30', '60', 'unlimited'];
  const frameRate = {
    value: loadPref('frame-rate', 'auto', (v) => FRAME_RATES.includes(v), { share: 'frame-rate' }),
    set(v) {
      if (!FRAME_RATES.includes(v)) return;
      this.value = v;
      savePref('frame-rate', v);
    }
  };
  // オンデマンド描画は既定で有効
  const onDemandRendering = {
    value: loadPref('on-demand-rendering', true, (v) => typeof v === 'boolean'),
    set(v) {
      this.value = Boolean(v);
      savePref('on-demand-rendering', this.value);
      onChange();
    }
  };
  // 画面の明るさ。描画した画像に CSS のフィルターを掛ける
  const brightness = {
    value: loadPref('brightness', 1, (v) => Number.isFinite(v) && v >= 0.5 && v <= 1.8, { share: 'brightness' }),
    set(v) {
      v = Math.round(Math.max(0.5, Math.min(1.8, Number(v) || 1)) * 100) / 100;
      this.value = v;
      savePref('brightness', v);
      renderer.domElement.style.filter = v === 1 ? '' : `brightness(${v})`;
    }
  };
  brightness.set(brightness.value);
  const section = {
    id: 'quality',
    order: 10,
    label: t('metaroom.settings.graphics'),
    icon: 'display',
    // プラグインはフック settings:quality で項目を加えられる
    items: () => hooks.applyFilters('settings:quality', [
      {
        type: 'select',
        label: t('metaroom.settings.quality'),
        options: Object.fromEntries(RENDER_QUALITY_LEVELS.map((q) => [q, t(`metaroom.settings.quality.${q}`)])),
        value: () => quality.state.quality,
        set: (v) => quality.set(v)
      },
      {
        type: 'select',
        label: t('metaroom.settings.distance'),
        options: Object.fromEntries(Object.keys(RENDER_DISTANCES).map((d) => [d, t(`metaroom.settings.distance.${d}`)])),
        value: () => renderDistance.value,
        set: (v) => renderDistance.set(v)
      },
      {
        type: 'select',
        label: t('metaroom.settings.frameRate'),
        options: Object.fromEntries(FRAME_RATES.map((r) => [r, t(`metaroom.settings.frameRate.${r}`)])),
        value: () => frameRate.value,
        set: (v) => frameRate.set(v)
      },
      {
        type: 'toggle',
        label: t('metaroom.settings.onDemandRendering'),
        note: t('metaroom.settings.onDemandRenderingNote'),
        value: () => onDemandRendering.value,
        set: (v) => onDemandRendering.set(v)
      },
      {
        type: 'range',
        label: t('metaroom.settings.brightness'),
        min: 0.5,
        max: 1.8,
        step: 0.05,
        value: () => brightness.value,
        set: (v) => brightness.set(v),
        format: (v) => `${Math.round(v * 100)}%`
      }
    ])
  };
  return { renderDistance, frameRate, onDemandRendering, brightness, section };
}
