import { createDiscordConfig } from './config.js';
import { isDiscordWebhookUrl, postDiscordWebhook } from './webhook.js';

const COMMANDS = [
  { id: 'help', description: 'ヘルプを表示する' },
  { id: 'status', description: '連携状態を表示する' },
  { id: 'set', description: 'Webhook URLを設定する' },
  { id: 'remove', description: 'Webhook設定を削除する' },
  { id: 'enable', description: '連携を有効にする' },
  { id: 'disable', description: '連携を無効にする' },
  { id: 'test', description: 'テスト通知を送信する' },
  { id: 'persistence', description: '保存方式を変更する' },
  { id: 'chat', description: 'チャット通知を切り替える' },
  { id: 'lifecycle', description: 'マルチプレイ通知を切り替える' },
  { id: 'join', description: '参加通知を切り替える' },
  { id: 'leave', description: '退出通知を切り替える' }
];

// 値を取る操作。候補は「操作 値」の2段目で出す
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
  return (VALUES[action.toLowerCase()] ?? []).map((id) => ({ id: action.toLowerCase() + ' ' + id, description: '' }));
}

const HELP = [
  'Discord Link — Metaroom → Discord (Webhook)',
  'チャット欄で入力します。',
  '/discord または /discord help — このヘルプ',
  '/discord status — 連携状態と通知設定',
  '/discord set <Webhook URL> — Webhook設定・連携ON',
  '/discord remove — Webhook設定を削除',
  '/discord enable / disable — 連携ON・OFF',
  '/discord test — テスト通知',
  '/discord persistence temporary / permanent — 保存方式（既定: temporary）',
  '/discord chat on / off — チャット通知',
  '/discord lifecycle on / off — セッション開始・終了通知（ホスト側）',
  '/discord join on / off — 参加通知（ホスト側）',
  '/discord leave on / off — 退出通知（ホスト側）',
  'テスト通知が届いたか、Discordチャンネル側でも確認してください。'
].join('\n');

function formatDuration(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = seconds % 60;
  if (hours) return `${hours}時間${minutes}分`;
  if (minutes) return `${minutes}分${remaining}秒`;
  return `${remaining}秒`;
}

export default function discordLink({ fetchImpl, FormDataImpl } = {}) {
  return {
    id: 'discord-link',
    requires: ['command', 'multiplayer'],
    setup(context) {
      const config = createDiscordConfig();
      const multiplayer = context.plugin('multiplayer');
      const hooks = context.hooks;
      const disposers = [];
      let disposed = false;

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

      function statusText() {
        const current = config.get();
        return [
          'Discord Link',
          `状態: ${current.enabled ? '有効' : '無効'}`,
          `Webhook: ${current.webhookUrl ? '設定済み' : '未設定'}`,
          `保存方式: ${config.persistence() === 'permanent' ? '永続' : '一時'}`,
          `チャット: ${current.notifications.chat ? 'ON' : 'OFF'}`,
          `マルチプレイ開始・終了: ${current.notifications.lifecycle ? 'ON' : 'OFF'}`,
          `参加通知: ${current.notifications.join ? 'ON' : 'OFF'}`,
          `退出通知: ${current.notifications.leave ? 'ON' : 'OFF'}`,
          `マルチプレイ: ${multiplayer.isConnected() ? (multiplayer.isHost() ? 'ホスト' : '参加中') : '未接続'}`
        ].join('\n');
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
            reply('Webhookを設定し、Discord連携を有効にしました。保存は一時的です。');
            return;
          }
          case 'remove':
            config.remove();
            reply('Webhook設定と保存済み設定を削除しました。');
            return;
          case 'enable':
            if (!config.get().webhookUrl) {
              reply('先に /discord set <Webhook URL> でWebhookを設定してください。');
              return;
            }
            config.setEnabled(true);
            reply('Discord連携を有効にしました。');
            return;
          case 'disable':
            config.setEnabled(false);
            reply('Discord連携を無効にしました。');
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
          case 'persistence':
            if (value !== 'temporary' && value !== 'permanent') {
              reply('使用方法: /discord persistence temporary | permanent');
              return;
            }
            config.setPersistence(value);
            reply(value === 'permanent'
              ? '設定をこのブラウザに永続保存します。'
              : '設定を一時保存に変更し、ブラウザに保存したWebhook設定を削除しました。');
            return;
          case 'chat':
          case 'lifecycle':
          case 'join':
          case 'leave': {
            const next = value.toLowerCase();
            if (next !== 'on' && next !== 'off') {
              reply(`使用方法: /discord ${action} on | off`);
              return;
            }
            config.setNotification(action.toLowerCase(), next === 'on');
            reply(`${action}通知を${next.toUpperCase()}にしました。`);
            return;
          }
          default:
            reply(HELP);
        }
      }

      // 自分が入力した発言。commandフィルターを通過した通常メッセージだけが届く。
      addHookOff(hooks.on('chat:send', (text) => {
        if (!enabled('chat') || typeof text !== 'string' || !text.trim()) return;
        void send(`🗨️ ${multiplayer.selfName?.() || 'プレイヤー'}:\n${text}`);
      }));

      // ホストは、参加者から届いたチャットを一度だけ転送する。
      // chat:receive は受信した遠隔発言に対して適用される。
      addHookOff(hooks.filter('chat:receive', (message, senderId) => {
        if (enabled('chat') && multiplayer.isHost() && message?.text) {
          const name = message.name || multiplayer.memberLabel(senderId);
          void send(`🗨️ ${name || 'プレイヤー'}:\n${message.text}`);
        }
        return message;
      }));

      addHookOff(hooks.on('multiplayer:session-open', (session) => {
        if (!enabled('lifecycle') || !multiplayer.isHost()) return;
        void send([
          '🟢 **Metaroom マルチプレイを開始しました**',
          session?.inviteUrl ? `参加URL: ${session.inviteUrl}` : ''
        ].filter(Boolean).join('\n'));
      }));

      addHookOff(hooks.on('multiplayer:session-close', (session) => {
        if (!enabled('lifecycle') || !multiplayer.isHost()) return;
        const duration = Number.isFinite(session?.durationMs)
          ? `セッション時間: ${formatDuration(session.durationMs)}`
          : '';
        void send([
          '🔴 **Metaroom マルチプレイを終了しました**',
          session?.inviteUrl ? `参加URL: ${session.inviteUrl}` : '',
          duration
        ].filter(Boolean).join('\n'), { keepalive: true, quiet: true });
      }));

      addHookOff(hooks.on('multiplayer:member-join', (member) => {
        if (!enabled('join') || !multiplayer.isHost()) return;
        void send(`👋 ${member?.name || 'プレイヤー'} が参加しました。`);
      }));

      addHookOff(hooks.on('multiplayer:member-leave', (member) => {
        if (!enabled('leave') || !multiplayer.isHost()) return;
        void send(`👋 ${member?.name || 'プレイヤー'} が退出しました。`);
      }));

      context.register('slash-command', 'discord', {
        description: 'Discord Webhook連携を設定・確認する',
        acceptsArgs: true,
        usage: '<操作> [値]',
        suggest,
        run: runCommand
      });

      context.onDispose?.(() => {
        disposed = true;
        for (const off of disposers.splice(0)) off();
      });

      return {
        status: statusText,
        config: () => config.get()
      };
    }
  };
}
