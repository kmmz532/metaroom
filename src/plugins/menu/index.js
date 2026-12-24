// アクションメニューへの入口（右下の「メニュー」ボタン・開く操作とキー・
// 標準項目「設定」と「ツール → 操作ガイド」）。
// 放射メニューそのものと項目の登録先（context.menu.add）はCoreの土台で、
// このプラグインは入口と標準項目を持つ。外すとボタン・キー・標準項目が消える
// （ほかのプラグインが登録した項目と、context.menu.toggle() は残る）。
// 既に同じidのボタンがあればそれを使い、二重に作らない。
export default function menu(options = {}) {
  const { buttonId = 'btn-action-menu', label, key = 'KeyR', items = true, ...unknown } = options;
  if (Object.keys(unknown).length)
    throw new Error(`menu プラグイン: 不明なオプション ${Object.keys(unknown).join('・')}`);
  if (key !== null && (typeof key !== 'string' || !key))
    throw new Error('menu プラグイン: key はキーコード（文字列）か null で指定してください');
  if (typeof items !== 'boolean')
    throw new Error('menu プラグイン: items は true か false で指定してください');
  return {
    id: 'menu',
    setup(context) {
      const toggle = () => context.menu.toggle();
      let button = buttonId ? document.getElementById(buttonId) : null;
      const created = !button && Boolean(buttonId);
      if (created)
        button = context.ui.frame.addButton({
          area: 'view',
          id: buttonId,
          label: label ?? context.t('metaroom.menu.title'),
          shortcut: 'menu',
          onClick: toggle
        });
      else if (button) button.addEventListener('click', toggle);
      context.register('command', 'menu', toggle);
      if (key)
        context.register('keybind', 'menu', {
          key,
          label: context.t('metaroom.menu.title'),
          group: context.t('metaroom.keys.group.other')
        });
      if (items) {
        context.menu.add('root', () => ({
          label: context.t('metaroom.settings.title'),
          icon: 'gear',
          order: 90,
          dialog: true,
          run: () => context.settings.open()
        }));
        context.menu.add('tools', () => ({
          label: context.t('metaroom.help'),
          icon: 'circle-question',
          order: 40,
          run: () => context.ui.frame.toggleHelp()
        }));
      }
      context.onDispose?.(() => {
        if (created) button?.remove();
        else button?.removeEventListener('click', toggle);
      });
      return {
        toggle,
        open: () => context.menu.open(),
        close: () => context.menu.close(),
        get state() { return context.menu.state; },
        button
      };
    }
  };
}
