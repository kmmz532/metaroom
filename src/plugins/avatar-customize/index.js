// 標準アバターのカスタマイズ。アクションメニューの「アバター」に項目を加え、色・着せ替え・アクセサリを変える画面を開く。
// 「表情」にも項目を加え、目や口をスライダーで調節する画面を開く。
// 設定は標準アバターの id ごとに保存する（表情は共通）。見た目の反映は本体の avatar/avatar-customize.js が行う
//
// options
//   player: createPlayer の戻り値 { avatar, view }
//   storageKey: 設定を保存する名前（prefs.js。既定 avatar-custom）。表情は、末尾に -expression を付けた名前で保存する
import {
  adjustableExpressions,
  CUSTOM_EXPRESSION,
  getActiveExpression,
  setCustomExpression,
  setExpression
} from '@metaroom/avatar/avatar-expression-state.js';
import { loadPref, savePref } from '../../prefs.js';
import { openCustomizeDialog } from './dialog.js';
import { openExpressionDialog } from './expression-dialog.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import './style.css';

export const lang = { ja_jp, en_us };

export default function avatarCustomize({ player: { avatar, view }, storageKey = 'avatar-custom' }) {
  return {
    id: 'avatar-customize',
    setup(context) {
      const { t, hooks, dialog } = context;
      const saved = () => loadPref(storageKey, {});
      const rotate = (dx, dy) => hooks.emit('look:rotate', { dx, dy });
      const open = () => openCustomizeDialog({ dialog, t, avatar, view, rotate });
      const expressionKey = `${storageKey}-expression`;
      setCustomExpression(loadPref(expressionKey, {}));
      const openExpression = () =>
        openExpressionDialog({ dialog, t, view, rotate, save: (value) => savePref(expressionKey, value) });
      hooks.filter('avatar:custom', (value, id) => saved()[id] ?? value);
      hooks.on('avatar:customize', (id, value) => savePref(storageKey, { ...saved(), [id]: value }));
      // すでに表示しているアバターにも反映する
      const value = avatar.customization && saved()[avatar.modelId];
      if (value) avatar.customization.set(value);
      context.menu.add('avatar', () => ({
        label: t('avatarCustomize.menu'),
        icon: 'palette',
        order: 30,
        visible: () => Boolean(avatar.customization),
        dialog: true,
        run: open
      }));
      context.menu.add('expression', () => ({
        label: t('avatarCustomize.menu'),
        icon: 'sliders',
        order: 100,
        active: getActiveExpression() === CUSTOM_EXPRESSION,
        visible: () => adjustableExpressions().length > 0,
        dialog: getActiveExpression() !== CUSTOM_EXPRESSION,
        // ほかの表情と同じく、もう一度選ぶと元に戻す
        run: () => (getActiveExpression() === CUSTOM_EXPRESSION ? setExpression(CUSTOM_EXPRESSION) : openExpression())
      }));
      return { open, openExpression };
    }
  };
}
