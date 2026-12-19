import { appendChatMarkdown } from './render.js';

export default function chatMarkdown() {
  return {
    id: 'chat-markdown',
    setup(context) {
      context.hooks.filter('chat:render', (handled, parent, text) => {
        if (handled) return handled;
        appendChatMarkdown(parent, text);
        return true;
      });
    }
  };
}
