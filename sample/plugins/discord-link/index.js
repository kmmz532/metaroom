import { createDiscordConfig } from './config.js';
import { createDiscordGateway } from './gateway.js';
import { isDiscordWebhookUrl, postDiscordWebhook } from './webhook.js';

export const DISCORD_LINK_EVENT = 'discord-link:message';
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

const COMMANDS = [
  { id: 'help', description: 'ヘルプを表示する' },
  { id: 'status', description: 'WebhookとBotの状態を表示する' },
  { id: 'set', description: 'Webhook URLを設定する' },
  { id: 'remove', description: 'Webhook設定を削除する' },
  { id: 'enable', description: 'Webhook送信を有効にする' },
  { id: 'disable', description: 'Webhook送信を無効にする' },
  { id: 'test', description: 'Webhookのテスト通知を送信する' },
  { id: 'connect', description: 'Bot接続設定を開く' },
  { id: 'disconnect', description: 'Bot Gatewayを切断する' },
  { id: 'persistence', description: 'Webhook設定の保存方式を変更する' },
  { id: 'chat', description: 'Webhookのチャット通知を切り替える' },
  { id: 'lifecycle', description: 'Webhookのセッション通知を切り替える' },
  { id: 'join', description: 'Webhookの参加通知を切り替える' },
  { id: 'leave', description: 'Webhookの退出通知を切り替える' }
];

const VALUES = {
  persistence: ['temporary', 'permanent'],
  chat: ['on', 'off'],
  lifecycle: ['on', 'off'],
  join: ['on', 'off'],
  leave: ['on', 'off']
};

function suggest(args = '') {
  const [action, value] = args.split(/\s+/);
  if (value === undefined)
    return COMMANDS.map((item) => (VALUES[item.id] ? { ...item, id: item.id + ' ' } : item));
  return (VALUES[action.toLowerCase()] ?? []).map((id) => ({
    id: action.toLowerCase() + ' ' + id,
    description: ''
  }));
}

const HELP = [
  'Discord Link — Metaroom ↔ Discord',
  'チャット欄で入力します。Webhook送信とBot受信は独立して設定できます。',
  '/discord または /discord help — このヘルプ',
  '/discord status — Webhook・Bot・通知設定の状態',
  '/discord set <Webhook URL> — MetaroomからDiscordへのWebhook送信を設定',
  '/discord remove — Webhook設定だけを削除（Bot接続には影響しません）',
  '/discord enable / disable — Webhook送信だけをON・OFF',
  '/discord test — Webhookのテスト通知',
  '/discord connect — Bot接続設定を開く（ホストのみ）',
  '/discord disconnect — DiscordからMetaroomへのBot受信を切断',
  '/discord persistence temporary / permanent — Webhook設定の保存方式（既定: temporary）',
  '/discord chat on / off — Webhookのチャット通知',
  '/discord lifecycle on / off — Webhookのセッション開始・終了通知',
  '/discord join on / off — Webhookの参加通知',
  '/discord leave on / off — Webhookの退出通知',
  'Webhookだけ、Botだけ、または両方を使用できます。Bot Tokenはホストのブラウザ内だけで使い、保存・共有しません。'
].join('\n');

function formatDuration(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = seconds % 60;
  if (hours) return hours + '時間' + minutes + '分';
  if (minutes) return minutes + '分' + remaining + '秒';
  return remaining + '秒';
}

export default function discordLink({ fetchImpl, FormDataImpl, WebSocketImpl, gatewayOptions = {} } = {}) {
  return {
    id: 'discord-link',
    requires: ['command', 'multiplayer'],
    optional: ['chat'],
    setup(context) {
      const config = createDiscordConfig();
      const multiplayer = context.plugin('multiplayer');
      const chat = context.plugin('chat', { optional: true });
      const hooks = context.hooks;
      const disposers = [];
      let settingsUpdater = null;
      let disposed = false;
      let gateway = null;
      let activeToken = '';
      let activeChannelId = '';
      let connectionState = 'disconnected';
      let botName = '';
      let lastBotError = '';
      const seenMessages = new Set();

      function refreshSettings() {
        settingsUpdater?.();
      }

      function setBotState(state, user = null, error = '') {
        connectionState = state;
        if (user?.username) botName = user.username;
        if (state === 'disconnected') botName = '';
        lastBotError = error;
        refreshSettings();
      }

      function botStateLabel() {
        return ({
          disconnected: '未接続',
          connecting: '接続中',
          resuming: '再接続中',
          reconnecting: '再接続中',
          ready: '接続済み',
          error: 'エラー'
        })[connectionState] || connectionState;
      }

      function statusText() {
        const current = config.get();
        const webhookState = current.webhookUrl
          ? (current.enabled ? '有効' : '無効')
          : '未設定';
        const lines = [
          'Discord Link',
          'Webhook送信: ' + webhookState,
          'Bot受信: ' + botStateLabel(),
          botName ? 'Bot: ' + botName : '',
          activeChannelId ? '受信チャンネル: ' + activeChannelId : '',
          'Bot Token: ' + (activeToken ? 'メモリ内のみ保持' : '未設定'),
          'Webhook保存方式: ' + (config.persistence() === 'permanent' ? '永続' : '一時'),
          'Webhookチャット通知: ' + (current.notifications.chat ? 'ON' : 'OFF'),
          'Webhookセッション通知: ' + (current.notifications.lifecycle ? 'ON' : 'OFF'),
          'Webhook参加通知: ' + (current.notifications.join ? 'ON' : 'OFF'),
          'Webhook退出通知: ' + (current.notifications.leave ? 'ON' : 'OFF'),
          'マルチプレイ: ' + (multiplayer.isConnected() ? (multiplayer.isHost() ? 'ホスト' : '参加中') : '未接続'),
          lastBotError
        ];
        return lines.filter(Boolean).join('\n');
      }

      function showIncomingMessage(message) {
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

        // chat:send には流さない。Webhook側への反射・無限ループを防ぐ。
        showIncomingMessage(normalized);
        hooks.emit('multiplayer:send', DISCORD_LINK_EVENT, normalized);
      }

      function disconnectBot() {
        const current = gateway;
        gateway = null;
        current?.disconnect();
        activeToken = '';
        activeChannelId = '';
        setBotState('disconnected');
        return Boolean(current);
      }

      function connectBot(token, channelId) {
        const nextToken = typeof token === 'string' ? token.trim() : '';
        const nextChannelId = typeof channelId === 'string' ? channelId.trim() : '';
        if (disposed) return false;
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

        disconnectBot();
        activeToken = nextToken;
        activeChannelId = nextChannelId;
        setBotState('connecting');
        try {
          gateway = createDiscordGateway(activeToken, {
            ...gatewayOptions,
            WebSocketImpl,
            onMessage: receiveDiscordMessage,
            onStatus(state, user) {
              setBotState(state, user);
            },
            onError(error, fatal) {
              const message = String(error?.message || error);
              console.warn('[discord-link] Discord Gateway error:', message);
              setBotState(fatal ? 'error' : connectionState, null, message);
              if (fatal) {
                gateway = null;
                activeToken = '';
                activeChannelId = '';
                refreshSettings();
              }
            }
          });
          return true;
        } catch (error) {
          gateway = null;
          activeToken = '';
          activeChannelId = '';
          setBotState('error', null, String(error?.message || error));
          context.ui?.showToast?.('Discord Botを接続できませんでした。設定を確認してください。');
          return false;
        }
      }

      function openSettings() {
        context.settings?.show('discord-link');
        context.settings?.open();
      }

      const enabled = (key) => {
        const current = config.get();
        return !disposed && current.enabled && Boolean(current.webhookUrl) && current.notifications[key] === true;
      };

      async function send(content, { keepalive = false, quiet = false } = {}) {
        const current = config.get();
        if (disposed || !current.enabled || !current.webhookUrl) return false;
        try {
          // no-cors のためHTTP応答は読めない。ここでの成功は送信要求のdispatchを意味する。
          await postDiscordWebhook(current.webhookUrl, content, { fetchImpl, FormDataImpl, keepalive });
          return true;
        } catch (error) {
          console.warn('[discord-link] Webhook request failed', error);
          if (!quiet) context.ui?.showToast?.('Discord Webhookへの送信要求に失敗しました');
          return false;
        }
      }

      function addHookOff(off) {
        if (typeof off === 'function') disposers.push(off);
      }

      async function runCommand(args, { reply = () => {} } = {}) {
        const [action = '', ...rest] = String(args ?? '').trim().split(/\s+/);
        const value = rest.join(' ').trim();

        switch (action.toLowerCase()) {
          case '':
          case 'help':
            reply(HELP);
            return;
          case 'status':
            reply(statusText());
            return;
          case 'set': {
            const url = rest[0];
            if (!url || !isDiscordWebhookUrl(url)) {
              reply('DiscordのWebhook URLを指定してください。');
              return;
            }
            config.setWebhookUrl(url);
            reply('Webhook送信を設定し、有効にしました。Bot受信の設定には影響しません。保存は一時的です。');
            return;
          }
          case 'remove':
            config.remove();
            reply('Webhook設定と保存済みのWebhook設定を削除しました。Bot接続には影響しません。');
            return;
          case 'enable':
            if (!config.get().webhookUrl) {
              reply('先に /discord set <Webhook URL> でWebhookを設定してください。');
              return;
            }
            config.setEnabled(true);
            reply('Webhook送信を有効にしました。Bot受信の状態は変更していません。');
            return;
          case 'disable':
            config.setEnabled(false);
            reply('Webhook送信を無効にしました。Bot受信の状態は変更していません。');
            return;
          case 'test': {
            if (!config.get().webhookUrl) {
              reply('先にWebhook URLを設定してください。');
              return;
            }
            const sent = await send('✅ Metaroom Discord Link テスト通知');
            reply(sent
              ? 'テスト通知の送信要求を出しました。Discordチャンネルに届いたか確認してください。'
              : 'テスト通知を送信できませんでした。Webhook設定とネットワークを確認してください。');
            return;
          }
          case 'connect':
            openSettings();
            reply('設定画面の「Discord連携」からBot Tokenと受信チャンネルIDを入力してください。接続できるのはマルチプレイのホストだけです。');
            return;
          case 'disconnect':
            disconnectBot();
            reply('Discord Botを切断しました。Webhook送信の設定には影響しません。');
            return;
          case 'persistence':
            if (value !== 'temporary' && value !== 'permanent') {
              reply('使用方法: /discord persistence temporary | permanent');
              return;
            }
            config.setPersistence(value);
            reply(value === 'permanent'
              ? 'Webhook設定をこのブラウザに永続保存します。'
              : 'Webhook設定を一時保存に変更し、ブラウザに保存したWebhook設定を削除しました。');
            return;
          case 'chat':
          case 'lifecycle':
          case 'join':
          case 'leave': {
            const next = value.toLowerCase();
            if (next !== 'on' && next !== 'off') {
              reply('使用方法: /discord ' + action + ' on | off');
              return;
            }
            config.setNotification(action.toLowerCase(), next === 'on');
            reply('Webhookの' + action + '通知を' + next.toUpperCase() + 'にしました。');
            return;
          }
          default:
            reply(HELP);
        }
      }

      // 自分が入力した発言。commandフィルターを通過した通常メッセージだけが届く。
      addHookOff(hooks.on('chat:send', (text) => {
        if (!enabled('chat') || typeof text !== 'string' || !text.trim()) return;
        void send((multiplayer.selfName?.() || 'プレイヤー') + ': ' + text);
      }));

      // ホストは、参加者から届いたチャットを一度だけWebhookへ転送する。
      addHookOff(hooks.filter('chat:receive', (message, senderId) => {
        if (enabled('chat') && multiplayer.isHost() && message?.text) {
          const name = message.name || multiplayer.memberLabel(senderId);
          void send((name || 'プレイヤー') + ': ' + message.text);
        }
        return message;
      }));

      addHookOff(hooks.on('multiplayer:session-open', (session) => {
        if (!enabled('lifecycle') || !multiplayer.isHost()) return;
        void send([
          '🟢 **Metaroom マルチプレイを開始しました**',
          session?.inviteUrl ? '参加URL: ' + session.inviteUrl : ''
        ].filter(Boolean).join('\n'));
      }));

      addHookOff(hooks.on('multiplayer:session-close', (session) => {
        if (!multiplayer.isHost()) return;
        if (enabled('lifecycle')) {
          const duration = Number.isFinite(session?.durationMs)
            ? 'セッション時間: ' + formatDuration(session.durationMs)
            : '';
          void send([
            '🔴 **Metaroom マルチプレイを終了しました**',
            session?.inviteUrl ? '参加URL: ' + session.inviteUrl : '',
            duration
          ].filter(Boolean).join('\n'), { keepalive: true, quiet: true });
        }
        // Webhook通知が無効でも、ホストセッション終了時にはBotを切断する。
        disconnectBot();
      }));

      addHookOff(hooks.on('multiplayer:member-join', (member) => {
        if (!enabled('join') || !multiplayer.isHost()) return;
        void send((member?.name || 'プレイヤー') + ' が参加しました。');
      }));

      addHookOff(hooks.on('multiplayer:member-leave', (member) => {
        if (!enabled('leave') || !multiplayer.isHost()) return;
        void send((member?.name || 'プレイヤー') + ' が退出しました。');
      }));

      addHookOff(hooks.on('multiplayer:event', (name, data, sender) => {
        if (name !== DISCORD_LINK_EVENT || multiplayer.isHost()) return;
        const hostId = multiplayer.hostId?.();
        if (!hostId || sender?.id !== hostId || !validRelayMessage(data)) return;
        showIncomingMessage(data);
      }));

      addHookOff(hooks.on('multiplayer:leave', () => disconnectBot()));

      context.register('slash-command', 'discord', {
        description: 'Discord Webhook・Botの双方向連携を設定・確認する',
        acceptsArgs: true,
        usage: '<操作> [値]',
        suggest,
        run: runCommand
      });

      context.settings?.addSection({
        id: 'discord-link',
        order: 45,
        label: 'Discord連携',
        icon: 'robot',
        build({ refreshers }) {
          const root = document.createElement('div');
          const note = document.createElement('p');
          note.textContent = 'Webhook送信は /discord set で設定します。Bot受信はホストのブラウザだけがGatewayへ接続し、Tokenは永続保存せず参加者にも送りません。';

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
            connectBot(token, channelInput.value);
            update();
          });

          const disconnectButton = document.createElement('button');
          disconnectButton.type = 'button';
          disconnectButton.className = 'btn';
          disconnectButton.textContent = 'Botを切断';
          disconnectButton.addEventListener('click', () => {
            disconnectBot();
            update();
          });

          actions.append(connectButton, disconnectButton);
          root.append(note, channelLabel, tokenLabel, actions, status);

          function update() {
            status.textContent = statusText();
            connectButton.disabled = disposed || !multiplayer.isConnected() || !multiplayer.isHost();
            disconnectButton.disabled = !activeToken && !gateway;
          }

          settingsUpdater = update;
          refreshers.push(update);
          update();
          return root;
        }
      });

      const onPageHide = () => disconnectBot();
      globalThis.addEventListener?.('pagehide', onPageHide);

      context.onDispose?.(() => {
        disposed = true;
        disconnectBot();
        globalThis.removeEventListener?.('pagehide', onPageHide);
        for (const off of disposers.splice(0)) off();
        settingsUpdater = null;
      });

      return {
        status: statusText,
        config: () => config.get(),
        connectBot,
        disconnectBot,
        isBotConnected: () => connectionState === 'ready'
      };
    }
  };
}
