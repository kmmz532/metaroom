// 初めて訪れたときに、使う標準アバターを選ぶ画面を開く。選んだアバターを自分の姿として表示し、正面から見て確認できる。
// 選択の保存と読み込みは player.avatar（avatar/avatar-loader.js の choose・needsChoice）が行う。
// createPlayer の後に登録する
//
// options
//   auto: 初めて訪れたときに自動で開くか（既定 true）
//   ids: 選択肢にする標準アバターの id（既定は defaultModels のすべて）
import { openPickerDialog } from './dialog.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };

export default function avatarPicker({ auto = true, ids = null, ...unknown } = {}) {
  if (Object.keys(unknown).length)
    throw new Error(`avatar-picker プラグイン: 不明なオプション ${Object.keys(unknown).join('・')}`);
  return {
    id: 'avatar-picker',
    lang,
    setup(context) {
      const { t, hooks, ui: { dialog } } = context;
      const { avatar, view } = context.player ?? {};
      if (!avatar?.choose)
        throw new Error('avatar-picker プラグインは createPlayer の後に登録してください（context.player がありません）');
      const choices = ids ? avatar.defaultIds.filter((id) => ids.includes(id)) : [...avatar.defaultIds];
      const rotate = (dx, dy) => hooks.emit('look:rotate', { dx, dy });
      let stopped = false; // 自動で開くのをやめたか
      let waiting = false; // 自動で開く画面を、まだ開いていないか
      let close = null; // 開いている画面を閉じる関数

      function open({ first = false } = {}) {
        if (close || choices.length === 0) return false;
        if (!openPickerDialog({ dialog, t, avatar, view, rotate, choices, first })) return false;
        waiting = false;
        close = () => dialog.closeDialog();
        dialog.onDialogClose(() => { close = null; });
        return true;
      }
      // ほかの画面が開いているときは、閉じるのを待つ
      const openFirst = () => {
        if (waiting) open({ first: true });
      };
      hooks.on('dialog:close', () => {
        if (waiting) setTimeout(openFirst);
      });
      function skip() {
        stopped = true;
        waiting = false;
        if (close) close();
        else avatar.choose(avatar.choice);
      }
      if (auto && choices.length > 1)
        avatar.needsChoice.then((needed) => {
          if (!needed || stopped) return;
          waiting = true;
          openFirst();
        });
      context.onDispose?.(() => {
        stopped = true;
        waiting = false;
        close?.();
      });
      context.menu.add('avatar', () => ({
        label: t('avatarPicker.menu'),
        icon: 'users-viewfinder',
        order: 11,
        visible: () => choices.length > 1,
        dialog: true,
        run: () => open()
      }));
      return {
        open: () => open(),
        skip
      };
    }
  };
}
