// avatar-loader プラグイン。アバター読み込みの本体（./loader.js の
// createAvatarLoader。player-control が生成に使う）と、topbar の読み込み
// 入口（モデル読込・フォルダ・衣装切替・標準に戻す・現在のアバター名・
// 画面へのドロップ読み込み）を持つ。
// topbar が使える画面では読み込みボタンを既定で出す。topbar が無い画面では
// ボタンを出さず、ドロップ読み込みだけ付ける。
// player が要るので createPlayer の後に登録する。外すと入口一式が消える
// （player.avatar.pickFiles() 等の API は残る）。
import { bindFileDrop, bindFileInputs } from '../../ui/file-drop.js';


function installTopbarButtons(frame, hooks, t, avatar, drop) {
  const elements = [];
  const load = frame.addButton({
    area: 'toolbar',
    id: 'btn-load-avatar',
    className: 'btn btn-blue',
    icon: 'upload',
    label: t('metaroom.avatar.loader.load'),
    onClick: () => avatar.pickFiles()
  });
  elements.push(load);

  // フォルダごと選ぶ（MMD や UnityPackage の付属ファイル用）
  const folderInput = document.createElement('input');
  folderInput.type = 'file';
  folderInput.multiple = true;
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.hidden = true;
  bindFileInputs([folderInput], (files) => avatar.loadFiles(files));
  const folder = frame.addButton({
    area: 'toolbar',
    id: 'btn-load-avatar-folder',
    className: 'btn btn-indigo',
    icon: 'folder-open',
    label: t('metaroom.avatar.loader.folder'),
    onClick: () => folderInput.click()
  });
  folder.append(folderInput);
  elements.push(folder);

  const cloth = frame.addButton({
    area: 'toolbar',
    id: 'btn-cloth',
    className: 'btn btn-amber hidden',
    label: t('metaroom.avatar.loader.cloth'),
    onClick: () => avatar.cycleClothTexture()
  });
  const reset = frame.addButton({
    area: 'toolbar',
    id: 'btn-reset-avatar',
    className: 'btn btn-slate hidden',
    label: t('metaroom.avatar.loader.reset'),
    onClick: () => avatar.reset()
  });
  const name = document.createElement('span');
  name.id = 'avatar-name-label';
  name.textContent = avatar.name ?? '';
  frame.toolbar.append(name);
  elements.push(cloth, reset, name);

  let unbindDrop = null;
  if (drop) {
    let overlay = document.getElementById('drop-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'drop-overlay';
      overlay.className = 'hidden';
      const text = document.createElement('div');
      text.textContent = t('metaroom.avatar.loader.drop');
      overlay.append(text);
      document.body.append(overlay);
      elements.push(overlay);
    }
    unbindDrop = bindFileDrop({ overlay, onFiles: (files) => avatar.loadFiles(files) });
  }

  const off = hooks?.on('avatar:change', (state) => {
    name.textContent = state.name;
    reset.classList.toggle('hidden', state.isDefault);
    cloth.classList.toggle('hidden', !state.hasClothVariants);
  });

  const dispose = () => {
    off?.();
    unbindDrop?.();
    for (const element of elements) element.remove();
  };
  dispose.elements = { load, folder, cloth, reset, name };
  return dispose;
}

// 旧入口 installAvatarBar(app, player) の互換。avatar-loader プラグイン化で
// 一度消したが、消した行が残るHTMLでは app.start() に届かず真っ暗になるため、
// 非推奨の互換として戻す。既定プラグインで既に入っていればそれを返し、
// 無ければ avatar-loader を登録する（exclude 済みなら理由付きエラー）。
let warnedInstallAvatarBar = false;
export function installAvatarBar(app, player, options = {}) {
  if (!app?.host?.use || !app.host.plugins)
    throw new Error('installAvatarBar: createMetaroom の app を渡してください');
  if (!player?.avatar?.pickFiles)
    throw new Error('installAvatarBar: createPlayer の戻り値を第2引数に渡してください');
  if (!warnedInstallAvatarBar) {
    warnedInstallAvatarBar = true;
    console.warn(
      '[metaroom] installAvatarBar は非推奨です。' +
        '全部入り版では avatar-loader が既定で入るので、この行は消してください'
    );
  }
  if (app.host.plugins.has('avatar-loader')) return app.host.plugins.get('avatar-loader');
  app.host.use(avatarLoader(options));
  return app.host.plugins.get('avatar-loader');
}

export default function avatarLoader(options = {}) {
  const { drop = true, ...unknown } = options;
  if (Object.keys(unknown).length)
    throw new Error(`avatar-loader プラグイン: 不明なオプション ${Object.keys(unknown).join('・')}`);
  if (typeof drop !== 'boolean')
    throw new Error('avatar-loader プラグイン: drop は true か false で指定してください');
  return {
    id: 'avatar-loader',
    setup(context) {
      const player = context.player;
      if (!player?.avatar?.pickFiles)
        throw new Error(
          'avatar-loader プラグインは createPlayer の後に登録してください（context.player がありません）'
        );
      const t = context.t ?? ((key) => key);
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
            text.textContent = t('metaroom.avatar.loader.drop');
            overlay.append(text);
            document.body.append(overlay);
          }
          unbind = bindFileDrop({ overlay, onFiles: (files) => player.avatar.loadFiles(files) });
        }
        const dispose = () => {
          unbind?.();
          overlay?.remove();
        };
        context.onDispose?.(dispose);
        return { elements: {}, dispose };
      }
      const dispose = installTopbarButtons(
        context.ui.frame,
        context.hooks,
        t,
        player.avatar,
        drop
      );
      context.onDispose?.(dispose);
      return { elements: dispose.elements, dispose };
    }
  };
}
