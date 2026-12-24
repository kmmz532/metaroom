// 表情のカスタマイズ。アクションメニューの「表情」に、登録したプリセットと、目・眉・口などをスライダーで調節する画面を開く項目を加える。
//
// options
//   player: createPlayer の戻り値 { view }
//   storageKey: 最後の調節を保存する名前（prefs.js。既定 expression-custom）。プリセットは、末尾に -presets を付けた名前で保存する
import {
  adjustableExpressions,
  CUSTOM_EXPRESSION,
  getActiveExpression,
  getCustomExpression,
  setCustomExpression,
  setExpression
} from '@metaroom/avatar/avatar-expression-state.js';
import { loadPref, savePref } from '../../prefs.js';
import { createPresetStore } from '../../ui/presets.js';
import { openExpressionDialog } from './dialog.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };
import { sameWeights } from './weights.js';

export const lang = { ja_jp, en_us };

export default function expressionCustomize({ player: { view }, storageKey = 'expression-custom' }) {
  return {
    id: 'expression-customize',
    lang,
    setup(context) {
      const { t, hooks, ui: { dialog, showToast } } = context;
      const save = (value) => savePref(storageKey, value);
      setCustomExpression(loadPref(storageKey, {}, undefined, { share: 'expression-custom' }));
      const store = createPresetStore({
        storageKey: `${storageKey}-presets`,
        share: 'expression-presets',
        valid: (value) => value !== null && typeof value === 'object'
      });
      const matches = ({ value }) => sameWeights(value, getCustomExpression());
      const { id = null, name = '' } = store.list().find(matches) ?? {};
      const draft = { id, name };
      const rotate = (dx, dy) => hooks.emit('look:rotate', { dx, dy });
      const open = () => openExpressionDialog({ dialog, t, view, rotate, save, store, draft, showToast });
      // ほかの表情と同じく、もう一度選ぶと元に戻す
      function toggle(preset) {
        const active = getActiveExpression() === CUSTOM_EXPRESSION;
        if (active && matches(preset)) {
          setExpression(CUSTOM_EXPRESSION);
          return;
        }
        setCustomExpression(preset.value);
        save(preset.value);
        Object.assign(draft, { id: preset.id, name: preset.name });
        if (!active) setExpression(CUSTOM_EXPRESSION);
      }
      context.menu.add('expression', () => {
        if (adjustableExpressions().length === 0) return [];
        const active = getActiveExpression() === CUSTOM_EXPRESSION;
        const current = active ? store.list().find(matches) : null;
        // 登録していない表情を使っている間は、「カスタマイズ」で元に戻す
        const unsaved = active && !current;
        return [
          ...store.list().map((preset) => ({
            label: preset.name,
            icon: 'face-smile',
            order: 60,
            active: preset === current,
            run: () => toggle(preset)
          })),
          {
            label: t('expressionCustomize.menu'),
            icon: 'sliders',
            order: 100,
            active: unsaved,
            dialog: !unsaved,
            run: () => (unsaved ? setExpression(CUSTOM_EXPRESSION) : open())
          }
        ];
      });
      return { open };
    }
  };
}
