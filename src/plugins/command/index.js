import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };
import { createCommandRouter } from './router.js';
import { registerBuiltins } from './builtins.js';

export const lang = { ja_jp, en_us };

// Chat is just one input/output adapter; callers can also execute commands via the API.
export default function command() {
  return {
    id: 'command',
    lang,
    setup(context) {
      context.defineRegistry('slash-command');
      const registry = context.registry('slash-command');
      const list = () => registry.entries()
        .map(([id, definition]) => ({ ...definition, id }))
        .sort((a, b) => a.id.localeCompare(b.id));
      registerBuiltins(context, (id, def) => context.register('slash-command', id, def), list);
      const router = createCommandRouter({
        list, t: context.t, onError: (error) => console.warn('Slash command failed', error)
      });
      const execute = (text, { reply = (message) => context.ui?.showToast?.(message) } = {}) => router.execute(text, { reply });
      // マインクラフトと同じく、/ キーで「/」を入力した状態のチャットを開く
      context.register('command', 'command.open', () => context.plugin('chat', { optional: true })?.overlay.open({ text: '/' }));
      context.register('keybind', 'command.open', {
        key: 'Slash',
        label: context.t('command.open'),
        group: context.t('metaroom.keys.group.other')
      });
      context.hooks.filter('chat:input', (text, reply) => text === null ? null : execute(text, { reply }));
      context.hooks.filter('chat:suggestions', (items, text) => [...items, ...router.suggestions(text)]);
      return { list, execute, suggestions: router.suggestions };
    }
  };
}
