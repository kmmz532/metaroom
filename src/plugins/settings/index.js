// 設定画面への入口（topbar右端の歯車ボタン）。
// 設定画面そのものと各節の登録（context.settings.addSection）はCoreの土台で、
// このプラグインは「開くボタンを出す」ことだけを持つ。外せばボタンが消える
// （メニューやゲームパッド等、ほかの入口からは開ける）。
// 既に同じidのボタンがあればそれを使い、二重に作らない。
export default function settings(options = {}) {
  const { buttonId = 'btn-settings', label, ...unknown } = options;
  if (Object.keys(unknown).length)
    throw new Error(`settings プラグイン: 不明なオプション ${Object.keys(unknown).join('・')}`);
  return {
    id: 'settings',
    setup(context) {
      const open = () => context.settings.open();
      let button = buttonId ? document.getElementById(buttonId) : null;
      const created = !button && Boolean(buttonId);
      if (created)
        button = context.ui.frame.addButton({
          area: 'toolbarEnd',
          id: buttonId,
          icon: 'gear',
          label: label ?? context.t('metaroom.settings.title'),
          onClick: open
        });
      else if (button) button.addEventListener('click', open);
      context.onDispose?.(() => {
        if (created) button?.remove();
        else button?.removeEventListener('click', open);
      });
      return { open, button };
    }
  };
}
