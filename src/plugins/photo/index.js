// 写真モードへの入口（右下のボタン列の「写真」ボタン）。
// 写真モードそのものはplayer-control側にあり、このプラグインは
// 「切り替えるボタンを出す」ことだけを持つ。外せばボタンが消える
// （キーやメニューからは切り替えられる）。
// playerが要るので createPlayer の後に登録する。既に同じidのボタンが
// あればそれを使い、二重に作らない（その場合はplayer側も同じボタンを
// 読むので、こちらではクリックを足さない）。
export default function photo(options = {}) {
  const { buttonId = 'btn-photo', label, ...unknown } = options;
  if (Object.keys(unknown).length)
    throw new Error(`photo プラグイン: 不明なオプション ${Object.keys(unknown).join('・')}`);
  return {
    id: 'photo',
    setup(context) {
      const player = context.player;
      if (!player?.photo)
        throw new Error('photo プラグインは createPlayer の後に登録してください（context.player がありません）');
      const toggle = () => player.photo.toggle();
      let button = buttonId ? document.getElementById(buttonId) : null;
      const created = !button && Boolean(buttonId);
      if (created) {
        button = context.ui.frame.addButton({
          area: 'view',
          id: buttonId,
          label: label ?? context.t('metaroom.photo.button'),
          shortcut: 'photo',
          onClick: toggle
        });
        // 視点ボタンより前に置く（写真→視点の並び）
        const viewButton = document.getElementById('btn-view');
        if (viewButton && viewButton.parentNode === button.parentNode)
          viewButton.before(button);
      }
      context.onDispose?.(() => { if (created) button?.remove(); });
      return { toggle, button, state: player.photo.state };
    }
  };
}
