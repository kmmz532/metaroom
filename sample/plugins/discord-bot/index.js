import { createDiscordGateway } from './gateway.js';

export const DISCORD_BOT_EVENT = 'discord-bot:message';
const MAX_RELAY_TEXT = 1500;
const SNOWFLAKE = /^\d{16,22}$/;

export function normalizeDiscordMessage(message, channelId) {
  if (!message || typeof message !== 'object') return null;
  if (message.channel_id !== channelId || !message.guild_id) return null;
  if (message.webhook_id || message.author?.bot || message.author?.system) return null;
  if (typeof message.id !== 'string' || !SNOWFLAKE.test(message.id)) return null;
  const text = typeof message.content === 'string' ? message.content.trim() : '';
  if (!text) return null;
  const author = message.member?.nick || message.author?.global_name || message.author?.username || 'Discord User';
  return {
    id: message.id,
    name: String(author).slice(0, 64),
    text: text.slice(0, MAX_RELAY_TEXT)
  };
}

function validRelayMessage(message) {
  return Boolean(
    message &&
    typeof message === 'object' &&
    typeof message.id === 'string' &&
    SNOWFLAKE.test(message.id) &&
    typeof message.name === 'string' &&
    message.name.length > 0 &&
    message.name.length <= 64 &&
    typeof message.text === 'string' &&
    message.text.length > 0 &&
    message.text.length <= MAX_RELAY_TEXT
  );
}

export default function discordBot({ WebSocketImpl, gatewayOptions = {} } = {}) {
  return {
    id: 'discord-bot',
    requires: ['command', 'multiplayer'],
    optional: ['chat'],
    setup(context) {
      const multiplayer = context.plugin('multiplayer');
      const chat = context.plugin('chat', { optional: true });
      const hooks = context.hooks;
      let gateway = null;
      let activeToken = '';
      let activeChannelId = '';
      let connectionState = 'disconnected';
      let botName = '';
      let lastError = '';
      const seenMessages = new Set();

      function setState(state, user = null, error = '') {
        connectionState = state;
        if (user?.username) botName = user.username;
        if (state === 'disconnected') botName = '';
        lastError = error;
      }

      function statusText() {
        const lines = [
          'Discord Bot',
          '接続状態: ' + ({
            disconnected: '未接続',
            connecting: '接続中',
            resuming: '再接続中',
            reconnecting: '再接続中',
            ready: '接続済み',
            error: 'エラー'
          }[connectionState] || connectionState),
          botName ? 'Bot: ' + botName : '',
          activeChannelId ? '受信チャンネル: ' + activeChannelId : '',
          'Bot Token: ' + (activeToken ? 'メモリ内のみ保持' : '未設定'),
          lastError
        ];
        return lines.filter(Boolean).join('\n');
      }

      function showMessage(message) {
        if (!chat?.overlay?.show) return;
        chat.overlay.show({
          name: 'Discord / ' + message.name,
          text: message.text,
          kind: 'chat'
        });
      }

      function receiveDiscordMessage(message) {
        if (!multiplayer.isHost() || !multiplayer.isConnected()) return;
        const normalized = normalizeDiscordMessage(message, activeChannelId);
        if (!normalized || seenMessages.has(normalized.id)) return;
        seenMessages.add(normalized.id);
        if (seenMessages.size > 300) seenMessages.delete(seenMessages.values().next().value);

        // chat:send には流さない。discord-link のWebhook送信へ反射してループするのを防ぐ。
        showMessage(normalized);
        hooks.emit('multiplayer:send', DISCORD_BOT_EVENT, normalized);
      }

      function disconnect({ clearCredentials = true } = {}) {
        const current = gateway;
        gateway = null;
        current?.disconnect();
        if (clearCredentials) {
          activeToken = '';
          activeChannelId = '';
        }
        setState('disconnected');
        return Boolean(current);
      }

      function connect(token, channelId) {
        const nextToken = typeof token === 'string' ? token.trim() : '';
        const nextChannelId = typeof channelId === 'string' ? channelId.trim() : '';
        if (!multiplayer.isConnected() || !multiplayer.isHost()) {
          context.ui?.showToast?.('Discord Botはマルチプレイのホストだけが接続できます。');
          return false;
        }
        if (!nextToken) {
          context.ui?.showToast?.('Bot Tokenを入力してください。');
          return false;
        }
        if (!SNOWFLAKE.test(nextChannelId)) {
          context.ui?.showToast?.('DiscordのチャンネルIDを確認してください。');
          return false;
        }

        disconnect();
        activeToken = nextToken;
        activeChannelId = nextChannelId;
        setState('connecting');
        try {
          gateway = createDiscordGateway(activeToken, {
            ...gatewayOptions,
            WebSocketImpl,
            onMessage: receiveDiscordMessage,
            onStatus(state, user) {
              setState(state, user);
            },
            onError(error, fatal) {
              const message = String(error?.message || error);
              console.warn('[discord-bot] Gateway error:', message);
              setState(fatal ? 'error' : connectionState, null, message);
              if (fatal) {
                gateway = null;
                activeToken = '';
                activeChannelId = '';
              }
            }
          });
          return true;
        } catch (error) {
          gateway = null;
          activeToken = '';
          activeChannelId = '';
          setState('error', null, String(error?.message || error));
          context.ui?.showToast?.('Discord Botを接続できませんでした。設定を確認してください。');
          return false;
        }
      }

      function openSettings() {
        context.settings?.show('discord-bot');
        context.settings?.open();
      }

      hooks.on('multiplayer:event', (name, data, sender) => {
        if (name !== DISCORD_BOT_EVENT || multiplayer.isHost()) return;
        const hostId = multiplayer.hostId?.();
        if (!hostId || sender?.id !== hostId || !validRelayMessage(data)) return;
        showMessage(data);
      });
      hooks.on('multiplayer:leave', () => disconnect());

      context.register('slash-command', 'discord-bot', {
        description: 'ホストのブラウザでDiscord Botを接続する',
        acceptsArgs: true,
        usage: '[help|status|connect|disconnect]',
        suggest: () => [
          { id: 'help', description: '使い方' },
          { id: 'status', description: '接続状態' },
          { id: 'connect', description: 'Bot接続設定を開く' },
          { id: 'disconnect', description: 'Botを切断する' }
        ],
        run(args, { reply = () => {} } = {}) {
          switch (String(args ?? '').trim().toLowerCase()) {
            case '':
            case 'help':
              reply([
                '/discord-bot status — 接続状態',
                '/discord-bot connect — 設定画面を開く',
                '/discord-bot disconnect — 切断する',
                'Bot Tokenはホストのブラウザ内だけで使用し、保存・共有しません。'
              ].join('\n'));
              return;
            case 'status':
              reply(statusText());
              return;
            case 'connect':
              openSettings();
              reply('設定画面の「Discord Bot」からBot Tokenと受信チャンネルIDを入力してください。');
              return;
            case 'disconnect':
              disconnect();
              reply('Discord Botを切断しました。');
              return;
            default:
              reply('使用方法: /discord-bot help');
          }
        }
      });

      context.settings?.addSection({
        id: 'discord-bot',
        order: 45,
        label: 'Discord Bot',
        icon: 'robot',
        build({ refreshers }) {
          const root = document.createElement('div');
          const note = document.createElement('p');
          note.textContent = 'ホストのブラウザだけがBot Gatewayへ接続します。Tokenは永続保存せず、参加者にも送りません。';
          const channelLabel = document.createElement('label');
          channelLabel.textContent = '受信するDiscordチャンネルID';
          const channelInput = document.createElement('input');
          channelInput.type = 'text';
          channelInput.autocomplete = 'off';
          channelInput.spellcheck = false;
          channelInput.maxLength = 22;
          channelInput.placeholder = '例: 123456789012345678';
          channelInput.value = activeChannelId;
          channelInput.setAttribute('aria-label', 'DiscordチャンネルID');
          channelLabel.append(channelInput);

          const tokenLabel = document.createElement('label');
          tokenLabel.textContent = 'Bot Token（保存されません）';
          const tokenInput = document.createElement('input');
          tokenInput.type = 'password';
          tokenInput.autocomplete = 'new-password';
          tokenInput.spellcheck = false;
          tokenInput.placeholder = 'Bot Token';
          tokenInput.setAttribute('aria-label', 'Discord Bot Token');
          tokenLabel.append(tokenInput);

          const status = document.createElement('p');
          status.setAttribute('role', 'status');
          const actions = document.createElement('div');
          actions.className = 'setting-actions';
          const connectButton = document.createElement('button');
          connectButton.type = 'button';
          connectButton.className = 'btn';
          connectButton.textContent = 'Botを接続';
          connectButton.addEventListener('click', () => {
            const token = tokenInput.value;
            tokenInput.value = '';
            connect(token, channelInput.value);
            update();
          });
          const disconnectButton = document.createElement('button');
          disconnectButton.type = 'button';
          disconnectButton.className = 'btn';
          disconnectButton.textContent = '切断';
          disconnectButton.addEventListener('click', () => {
            disconnect();
            update();
          });
          actions.append(connectButton, disconnectButton);
          root.append(note, channelLabel, tokenLabel, actions, status);

          function update() {
            status.textContent = statusText();
            connectButton.disabled = !multiplayer.isConnected() || !multiplayer.isHost();
            disconnectButton.disabled = !activeToken && !gateway;
          }
          refreshers.push(update);
          update();
          return root;
        }
      });

      const onPageHide = () => disconnect();
      globalThis.addEventListener?.('pagehide', onPageHide);
      context.onDispose?.(() => {
        disconnect();
        globalThis.removeEventListener?.('pagehide', onPageHide);
      });

      return {
        connect,
        disconnect,
        status: statusText,
        isConnected: () => connectionState === 'ready'
      };
    }
  };
}
