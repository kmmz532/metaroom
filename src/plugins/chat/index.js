// チャットのプラグイン。画面（chat-overlay.js）と吹き出し（chat-bubbles.js）を作る。
// 送受信はマルチプレイ側が行い、返り値の overlay・bubbles を通して表示する
import defaults from './config.json';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { mergeConfig } from '../../config.js';
import { loadPref, savePref } from '../../prefs.js';
import { createChatBubbles } from './chat-bubbles.js';
import { createChatOverlay } from './chat-overlay.js';
import { parseChatInput, matchingChatCommands } from './chat-commands.js';
import { runCommand } from '../../input/controls.js';
import './chat-bubbles.css';

export const lang = { ja_jp, en_us };
export { defaults };

// key: 入力欄を開くキー（既定 KeyT。null で登録しない）。操作 chat と同じ ID のキー操作として登録する
export default function chat({ config = {}, t, onSend, parent, toolbar, key = 'KeyT' } = {}) {
  const merged = mergeConfig(defaults, config);
  return {
    id: 'chat',
    setup(context = {}) {
      const translate = t || context.t || ((key) => key);
      // 送信はフック chat:send でも受け取れる。onSend を渡せばそちらも呼ぶ
      context.defineRegistry?.('chat-command');
      const commands = context.registry?.('chat-command') ?? new Map();
      const add = (id, value) => context.register && context.registry ? context.register('chat-command', id, value) : commands.set(id, value);
      const list = () => Array.from(commands.entries()).map(([id, command]) => ({ id, ...command })).sort((a,b) => a.id.localeCompare(b.id));
      const system = text => overlay.show({ text, kind: 'system' });
      add('help', { description: translate('chat.command.help'), run: () => list().forEach(cmd => system('/'+cmd.id+' — '+cmd.description)) });
      for (const [id, action] of [['view','cycleView'],['photo','photo']]) {
        add(id, { description: translate('chat.command.'+id), run: () => {
          const controls = context.registry?.('command');
          if (!controls || context.hooks?.applyFilters('input:command', true, action) === false || !runCommand(controls, action)) system(translate('chat.command.unavailable'));
        }});
      }
      const send = (text) => {
        const parsed = parseChatInput(text);
        if (parsed.kind === 'command') {
          const command = commands.get(parsed.name);
          if (!command) system(translate('chat.command.unknown', { name: parsed.name }));
          else if (parsed.args && !command.acceptsArgs) system('/'+parsed.name+' — '+command.description);
          else command.run(parsed.args, { reply: system });
          return;
        }
        context.emit?.('chat:send', parsed.text);
        onSend?.(parsed.text);
      };
      const overlay = createChatOverlay({ config: merged.overlay, t: translate, onSend: send, suggestions: text => matchingChatCommands(text, list()), parent, toolbar });
      const bubbles = createChatBubbles({ config: merged.bubble, parent });
      const namePreference = 'chat-show-names';
      let showNames = loadPref(namePreference, true, undefined, { share: namePreference });
      bubbles.showNames(showNames);
      const bubblePreference = 'chat-show-bubbles';
      let showBubbles = loadPref(bubblePreference, true, undefined, { share: bubblePreference });
      bubbles.showBubbles(showBubbles);
      context.settings?.addSection({
        id: 'chat',
        order: 25,
        icon: 'comment',
        label: translate('chat.label'),
        items: [
          {
            type: 'toggle',
            label: translate('chat.showNames'),
            value: () => showNames,
            set(value) {
              showNames = value;
              savePref(namePreference, value);
              bubbles.showNames(value);
            }
          },
          {
            type: 'toggle',
            label: translate('chat.showBubbles'),
            value: () => showBubbles,
            set(value) {
              showBubbles = value;
              savePref(bubblePreference, value);
              bubbles.showBubbles(value);
            }
          }
        ]
      });
      context.onDispose?.(() => {
        overlay.dispose();
        bubbles.dispose();
      });
      context.register?.('command', 'chat.open', overlay.open);
      if (key && context.register) {
        context.register('command', 'chat', overlay.open);
        context.register('keybind', 'chat', {
          key,
          label: translate('chat.label'),
          group: translate('metaroom.keys.group.other')
        });
      }
      context.on?.('frame', (_dt, camera) => {
        if (camera && !document.body.classList.contains('photo-mode')) bubbles.update(camera);
      });
      return { overlay, bubbles };
    }
  };
}

export { createChatBubbles, createChatOverlay };
