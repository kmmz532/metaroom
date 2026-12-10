// チャットのプラグイン。画面（chat-overlay.js）と吹き出し（chat-bubbles.js）を作る。
// 送受信はマルチプレイ側が行い、返り値の overlay・bubbles を通して表示する
import defaults from './config.json';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { mergeConfig } from '../../config.js';
import { createChatBubbles } from './chat-bubbles.js';
import { createChatOverlay } from './chat-overlay.js';

export const lang = { ja_jp, en_us };
export { defaults };

export default function chat({ config = {}, t, onSend, parent, toolbar } = {}) {
  const merged = mergeConfig(defaults, config);
  return {
    id: 'chat',
    setup(context = {}) {
      const translate = t || context.t || ((key) => key);
      // 送信はフック chat:send でも受け取れる。onSend を渡せばそちらも呼ぶ
      const send = (text) => {
        context.emit?.('chat:send', text);
        onSend?.(text);
      };
      const overlay = createChatOverlay({ config: merged.overlay, t: translate, onSend: send, parent, toolbar });
      const bubbles = createChatBubbles({ config: merged.bubble, parent });
      context.register?.('command', 'chat.open', overlay.open);
      context.on?.('frame', (dt, camera) => camera && bubbles.update(camera));
      return { overlay, bubbles };
    }
  };
}

export { createChatBubbles, createChatOverlay };
