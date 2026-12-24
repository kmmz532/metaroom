// 上部のバー（topbar）にアバター読み込みのボタンを足す。
// モデル読込（ファイル選択）・フォルダ・衣装切替・標準に戻す・現在のアバター名。
// script タグ版でも、HTML に要素を書かずにこの1行で出せる。
//
//   const player = Metaroom.createPlayer(app, {
//     avatar: { defaultModels: MetaroomDefaultAvatars.DEFAULT_AVATAR_MODELS }
//   });
//   Metaroom.installAvatarBar(app, player);
//
// 戻り値は片付け用の関数（ボタンと名前表示を外す）。
import { bindFileDrop, bindFileInputs } from '../ui/file-drop.js';

export function installAvatarBar(app, player, { drop = true } = {}) {
  const avatar = player?.avatar;
  if (!app?.frame?.addButton || !avatar?.pickFiles)
    throw new Error('installAvatarBar: app (createMetaroom) and player (createPlayer) are required');
  const t = app.t ?? ((key) => key);
  const elements = [];

  const load = app.frame.addButton({
    area: 'toolbar',
    id: 'btn-load-avatar',
    className: 'btn btn-blue',
    icon: 'upload',
    label: t('metaroom.avatar.bar.load'),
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
  const folder = app.frame.addButton({
    area: 'toolbar',
    id: 'btn-load-avatar-folder',
    className: 'btn btn-indigo',
    icon: 'folder-open',
    label: t('metaroom.avatar.bar.folder'),
    onClick: () => folderInput.click()
  });
  folder.append(folderInput);
  elements.push(folder);

  const cloth = app.frame.addButton({
    area: 'toolbar',
    id: 'btn-cloth',
    className: 'btn btn-amber hidden',
    label: t('metaroom.avatar.bar.cloth'),
    onClick: () => avatar.cycleClothTexture()
  });
  const reset = app.frame.addButton({
    area: 'toolbar',
    id: 'btn-reset-avatar',
    className: 'btn btn-slate hidden',
    label: t('metaroom.avatar.bar.reset'),
    onClick: () => avatar.reset()
  });
  const name = document.createElement('span');
  name.id = 'avatar-name-label';
  name.textContent = avatar.name ?? '';
  app.frame.toolbar.append(name);
  elements.push(cloth, reset, name);

  // 画面へのドロップでも読み込める（案内表示付き）。既に案内要素があればそれを使う
  let unbindDrop = null;
  if (drop) {
    let overlay = document.getElementById('drop-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'drop-overlay';
      overlay.className = 'hidden';
      const text = document.createElement('div');
      text.textContent = t('metaroom.avatar.bar.drop');
      overlay.append(text);
      document.body.append(overlay);
      elements.push(overlay);
    }
    unbindDrop = bindFileDrop({ overlay, onFiles: (files) => avatar.loadFiles(files) });
  }

  const off = app.hooks?.on('avatar:change', (state) => {
    name.textContent = state.name;
    reset.classList.toggle('hidden', state.isDefault);
    cloth.classList.toggle('hidden', !state.hasClothVariants);
  });

  const dispose = () => {
    off?.();
    unbindDrop?.();
    for (const element of elements) element.remove();
  };
  // プラグイン形（avatar-bar）から要素を触れるように、片付け関数に付けて返す
  dispose.elements = { load, folder, cloth, reset, name };
  return dispose;
}
