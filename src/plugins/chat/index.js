// チャットのプラグイン。画面（chat-overlay.js）と吹き出し（chat-bubbles.js）を作る。
// 送受信はマルチプレイ側が行い、返り値の overlay・bubbles を通して表示する
import defaults from './config.json' with { type: 'json' };
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };
import { mergeConfig } from '../../config.js';
import { loadPref, savePref } from '../../prefs.js';
import { createChatBubbles } from './chat-bubbles.js';
import { createChatOverlay } from './chat-overlay.js';
import './chat-bubbles.css';

export const lang = { ja_jp, en_us };
export { defaults };

// key: 入力欄を開くキー（既定 KeyT。null で登録しない）。操作 chat と同じ ID のキー操作として登録する
export default function chat({ config = {}, t, onSend, parent, toolbar, key = 'KeyT' } = {}) {
  const merged = mergeConfig(defaults, config);
  return {
    id: 'chat',
    lang,
    hooks: [
      'chat:input',
      'chat:receive',
      'chat:render',
      'chat:send',
      'chat:suggestions',
      'label:place'
    ],
    setup(context = {}) {
      const translate = t || context.t || ((key) => key);
      // 送信はフック chat:send でも受け取れる。onSend を渡せばそちらも呼ぶ
      const reply = (text, { open = false, error = false } = {}) => {
        if (open) overlay.open({ immediate: true });
        overlay.show({ text, kind: error ? 'error' : 'system' });
      };
      const send = (text) => {
        const message = context.hooks ? context.hooks.applyFilters('chat:input', text, reply) : text;
        if (typeof message !== 'string' || !message) return;
        context.hooks?.emit('chat:send', message);
        onSend?.(message);
      };
      const renderMessage = (parent, text) => {
        if (!context.hooks?.applyFilters('chat:render', false, parent, text)) {
          parent.append(parent.ownerDocument.createTextNode(text));
        }
      };
      const overlay = createChatOverlay({
        config: merged.overlay, t: translate, onSend: send, parent, toolbar: toolbar === undefined ? context.ui?.frame : toolbar, renderMessage,
        suggestions: (text) => context.hooks?.applyFilters('chat:suggestions', [], text) ?? []
      });
      const bubbles = createChatBubbles({ config: merged.bubble, parent, renderMessage, onChange: () => context.invalidate?.(),
        place: (element, position, distance) => context.hooks?.applyFilters('label:place', false, element, position, distance) ?? false });
      const namePreference = 'chat-show-names';
      let showNames = loadPref(namePreference, true, undefined, { share: namePreference });
      bubbles.showNames(showNames);
      const bubblePreference = 'chat-show-bubbles';
      let showBubbles = loadPref(bubblePreference, true, undefined, { share: bubblePreference });
      bubbles.showBubbles(showBubbles);
      const display = {
        get: (id) => id === 'names' ? showNames : showBubbles,
        set(id, value) {
          if (id === 'names') {
            showNames = Boolean(value);
            savePref(namePreference, showNames);
            bubbles.showNames(showNames);
          } else if (id === 'bubbles') {
            showBubbles = Boolean(value);
            savePref(bubblePreference, showBubbles);
            bubbles.showBubbles(showBubbles);
          }
        }
      };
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
            set: (value) => display.set('names', value)
          },
          {
            type: 'toggle',
            label: translate('chat.showBubbles'),
            value: () => showBubbles,
            set: (value) => display.set('bubbles', value)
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
      context.hooks?.on('frame', (_dt, camera) => {
        if (camera && !document.body.classList.contains('photo-mode')) bubbles.update(camera);
      }, { active: bubbles.speaking });
      return { overlay, bubbles, display };
    }
  };
}

export { createChatBubbles, createChatOverlay };
