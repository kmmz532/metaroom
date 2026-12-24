// アバターバー（topbarのアバター読み込み一式）。
// ボタン1個だけではなく、モデル読込・フォルダ・衣装切替・標準に戻す・
// 現在のアバター名表示・画面へのドロップ読み込み（案内表示付き）までを持つ。
// アバターの読み込み自体はplayer-control側で、このプラグインは入口と表示を持つ。
// 外すと一式が消える（player.avatar.pickFiles() 等のAPIは残る）。
// playerが要るので createPlayer の後に登録する。
import { installAvatarBar } from '../../avatar/avatar-bar.js';
import { bindFileDrop } from '../../ui/file-drop.js';

export default function avatarBar(options = {}) {
  const { drop = true, ...unknown } = options;
  if (Object.keys(unknown).length)
    throw new Error(`avatar-bar プラグイン: 不明なオプション ${Object.keys(unknown).join('・')}`);
  if (typeof drop !== 'boolean')
    throw new Error('avatar-bar プラグイン: drop は true か false で指定してください');
  return {
    id: 'avatar-bar',
    setup(context) {
      const player = context.player;
      if (!player?.avatar?.pickFiles)
        throw new Error('avatar-bar プラグインは createPlayer の後に登録してください（context.player がありません）');
      // topbarが無い画面ではボタンを出さず、ドロップ読み込みだけ付ける
      if (!context.ui?.frame?.addButton) {
        let unbind = null;
        let overlay = null;
        if (drop) {
          overlay = document.getElementById('drop-overlay');
          if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'drop-overlay';
            overlay.className = 'hidden';
            const text = document.createElement('div');
            text.textContent = context.t('metaroom.avatar.bar.drop');
            overlay.append(text);
            document.body.append(overlay);
          }
          unbind = bindFileDrop({ overlay, onFiles: (files) => player.avatar.loadFiles(files) });
        }
        const dispose = () => { unbind?.(); overlay?.remove(); };
        context.onDispose?.(dispose);
        return { elements: {}, dispose };
      }
      const dispose = installAvatarBar(
        { frame: context.ui.frame, hooks: context.hooks, t: context.t },
        player,
        { drop }
      );
      context.onDispose?.(dispose);
      return { elements: dispose.elements, dispose };
    }
  };
}
