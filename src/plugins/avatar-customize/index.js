// 標準アバターのカスタマイズ。アクションメニューの「アバター」に項目を加え、色・着せ替え・アクセサリを変える画面を開く。
// 設定は標準アバターの id ごとに保存する。読み込んだモデルの外見はこのプラグインで適用する
//
// options
//   player: createPlayer の戻り値 { avatar, view }
//   storageKey: 設定を保存する名前（prefs.js。既定 avatar-custom）
import { loadPref, savePref } from '../../prefs.js';
import { openCustomizeDialog } from './dialog.js';
import { createAppearanceProvider } from '../../avatar/appearance-model.js';
import { addPreset, cleanPresets, mergePresets, removePreset } from './presets.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };
import './style.css';

export const lang = { ja_jp, en_us };

export default function avatarCustomize({ player: { avatar, view }, storageKey = 'avatar-custom' }) {
  return {
    id: 'avatar-customize',
    lang,
    setup(context) {
      const { t, hooks, ui: { dialog } } = context;
      const saved = () =>
        loadPref(storageKey, {}, undefined, {
          share: 'avatar-custom',
          merge: (current, carried) => ({ ...current, ...carried })
        });
      // 標準アバターを使っていなくても、引き継ぎの対象として登録する
      saved();
      // プリセット（名前付きの設定）。設定と同じくほかのワールドへ引き継ぐ
      const presetKey = `${storageKey}-presets`;
      const loadPresets = () =>
        cleanPresets(loadPref(presetKey, [], undefined, {
          share: 'avatar-custom-presets',
          merge: mergePresets
        }));
      loadPresets();
      const presets = {
        list: loadPresets,
        // 保存できたら true。名前が空・上限超過などは false
        save: (name, value) => {
          const next = addPreset(loadPresets(), name, value);
          if (!next) return false;
          savePref(presetKey, next);
          return true;
        },
        remove: (name) => savePref(presetKey, removePreset(loadPresets(), name))
      };
      const rotate = (dx, dy) => hooks.emit('look:rotate', { dx, dy });
      const appearance = createAppearanceProvider(() => context.invalidate());
      hooks.filter('avatar:appearance', () => appearance);
      let edited = null; // 開いている画面が対象とするアバターの定義
      const open = () => {
        if (!openCustomizeDialog({ dialog, t, avatar, view, rotate, hooks, presets })) return false;
        edited = avatar.customization.definition;
        dialog.onDialogClose(() => {
          edited = null;
        });
        return true;
      };
      // 読み込みの完了などで別のアバターに変わったときは、新しいアバターを対象に開き直す
      hooks.on('avatar:change', () => {
        if (!edited || avatar.customization?.definition === edited) return;
        dialog.closeDialog();
        open();
      });
      hooks.filter('avatar:custom', (value, id) => saved()[id] ?? value);
      hooks.on('avatar:customize', (id, value) => savePref(storageKey, { ...saved(), [id]: value }));
      // すでに表示しているアバターにも反映する
      avatar.refreshAppearance();
      context.menu.add('avatar', () => ({
        label: t('avatarCustomize.menu'),
        icon: 'palette',
        order: 30,
        visible: () => Boolean(avatar.customization),
        dialog: true,
        run: open
      }));
      return { open };
    }
  };
}
