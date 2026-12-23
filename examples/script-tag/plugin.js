// URLで読み込むプラグインの例。default export に、プラグインを返す関数を置く。
// 読み込み側: createMetaroom({ plugins: ['./plugin.js'] }) か app.loadPlugin('./plugin.js')
export default function helloPlugin(options = {}) {
  return {
    id: 'hello',
    setup(context) {
      context.ui.frame.addButton({
        area: 'toolbar',
        label: options.label ?? 'hello',
        onClick: () => context.ui.showToast('hello from plugin')
      });
      return { hello: () => 'hi' };
    }
  };
}
