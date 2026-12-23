// 見た目（シェーダー）の切り替え。設定画面の「シェーダー」で、登録した見た目から選ぶ。
// 「なし」は効果を通さずに描画する。既定の「シンプル」は薄い影だけ、「リッチ」は影と画面全体の効果を加える。
// 「カスタム」は、画面で入力した GLSL を通す（custom.js）。
//
// 登録先 shader-style: 見た目。{ label, order?, objects?（createObjects で置いた物の艶と縁の光の強さ。0〜1）, create?(context, { shadowRange }) }
//   create は画面全体の効果を作り、{ render(draw, camera), dispose() } を返す。選んだときに作り、ほかを選ぶと片付ける。
//   shadowRange() は設定画面で選んだ影の描画距離（m）を返す。
//   draw() は今のレンダーターゲットに 1 フレームを描画する
// options
//   style: 選んでいないときの見た目（既定 simple）
//   prefPrefix: 設定を保存する名前の先頭に付ける文字列（createPlayer の prefPrefix と同じ。既定は空）
import { loadPref, savePref } from '../../prefs.js';
import { checkCode, createCustomStyle, SAMPLE_CODE } from './custom.js';
import { openCodeEditor } from './editor.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };
import { createRichStyle } from './rich.js';
import { createShadows, DEFAULT_SHADOW_RANGE } from './shadows.js';

export const lang = { ja_jp, en_us };

const NONE = 'none';
const CUSTOM = 'custom';
// 元の明るさに近いまま、薄く、縁をあまりぼかさない影だけを付ける。影は小さい画像に描く
const SIMPLE_SHADOWS = { ambient: 0.92, direct: 1.2, size: 1024, blur: 1 };
const SHADOW_RANGES = [6, 12, 24, 48]; // 選べる影の描画距離（m）

export default function shaders({ style: initial = 'simple', prefPrefix = '' } = {}) {
  return {
    id: 'shaders',
    lang,
    setup(context) {
      const { t, hooks, render: { renderer }, ui: { dialog } } = context;
      const styleKey = `${prefPrefix}shader-style`;
      const codeKey = `${prefPrefix}shader-code`;
      const rangeKey = `${prefPrefix}shadow-distance`;
      let range = loadPref(rangeKey, DEFAULT_SHADOW_RANGE, (value) => SHADOW_RANGES.includes(value), {
        share: 'shadow-distance'
      });
      const shadowRange = () => range;
      const simpleShadows = (c) => createShadows(c, { ...SIMPLE_SHADOWS, range: shadowRange });
      context.defineRegistry('shader-style');
      const styles = context.registry('shader-style');
      context.register('shader-style', NONE, { label: t('shaders.none'), order: 0 });
      context.register('shader-style', 'simple', {
        label: t('shaders.simple'),
        order: 10,
        create: simpleShadows
      });
      context.register('shader-style', 'rich', {
        label: t('shaders.rich'),
        order: 20,
        objects: 1,
        create: createRichStyle
      });
      let code = loadPref(codeKey, SAMPLE_CODE, (value) => typeof value === 'string');
      const draft = { code };
      context.register('shader-style', CUSTOM, {
        label: t('shaders.custom'),
        order: 90,
        create: (c) => createCustomStyle(c, code, simpleShadows(c))
      });

      let selected = loadPref(styleKey, initial, (value) => typeof value === 'string', {
        share: 'shader-style',
        // 入力した GLSL は引き継がないため、カスタムの選択も引き継がない
        merge: (current, carried) => (carried !== CUSTOM && styles.has(carried) ? carried : current)
      });
      const current = () => [selected, initial].find((id) => styles.has(id)) ?? NONE;
      // 作った画面全体の効果。{ id, effect }
      let active = null;
      function discard() {
        active?.effect?.dispose();
        active = null;
      }
      function effect() {
        const id = current();
        if (active?.id !== id) {
          discard();
          active = { id, effect: styles.get(id).create?.(context, { shadowRange }) ?? null };
        }
        return active.effect;
      }

      // 物の素材に、艶と縁の光を加える。強さが 0 の間は元の色のまま。
      // 同じ素材は、加えた後も共有する（描画をまとめるため）
      const strength = { value: 0 };
      const extended = new Map();
      context.hooks.filter('object:material', (material) => {
        if (!material.isMeshLambertMaterial) return material;
        if (!extended.has(material))
          extended.set(material, context.shaders.extend(material, 'shaders/object', { uniforms: { strength } }));
        return extended.get(material);
      });

      // 見た目が変わるとシェーダーも変わるため、揃うまで前の画面を保つ（app.js の shader-readiness）
      context.hooks.filter('render:key', (key) => `${key}/${renderer.xr.isPresenting ? '' : current()}`);
      context.hooks.filter('render:frame', (draw, camera) => () => {
        strength.value = styles.get(current()).objects ?? 0;
        // VR では左右の目の描画先を three.js が管理するため、画面全体の効果を通さない
        const screen = renderer.xr.isPresenting ? null : effect();
        return screen ? screen.render(draw, camera) : draw();
      });
      context.onDispose(discard);

      function set(id) {
        selected = id;
        savePref(styleKey, id);
      }
      // エラーのあるコードは保存せず、今の見た目のままにする
      function applyCode(next) {
        const error = checkCode(context, next);
        if (error !== null) return error;
        code = next;
        savePref(codeKey, code);
        discard();
        set(CUSTOM);
        return null;
      }
      // 重すぎるコードで描画が止まったときに、次の起動でも止まらないようにする
      const onContextLost = () => {
        if (current() === CUSTOM && !document.hidden) set(NONE);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);
      context.onDispose(() => renderer.domElement.removeEventListener('webglcontextlost', onContextLost));
      context.settings.addSection({
        id: 'shaders',
        order: 15,
        label: t('shaders.title'),
        icon: 'display',
        items: () => [
          {
            type: 'select',
            label: t('shaders.style'),
            options: Object.fromEntries(
              [...styles.entries()]
                .sort(([, a], [, b]) => (a.order ?? 50) - (b.order ?? 50))
                .map(([id, style]) => [id, style.label ?? id])
            ),
            value: current,
            set
          },
          {
            type: 'select',
            label: t('shaders.shadowDistance'),
            options: Object.fromEntries(SHADOW_RANGES.map((value) => [value, `${value} m`])),
            value: () => String(range),
            set(value) {
              range = Number(value);
              savePref(rangeKey, range);
            }
          },
          {
            type: 'button',
            label: t('shaders.code'),
            note: t('shaders.codeNote'),
            button: t('shaders.edit'),
            run() {
              dialog.closeDialog();
              openCodeEditor({ dialog, t, hooks, draft, sample: SAMPLE_CODE, apply: applyCode });
            }
          }
        ]
      });
      return { current, set };
    }
  };
}
