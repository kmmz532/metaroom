const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';
const INTENTS = (1 << 0) | (1 << 9) | (1 << 15); // GUILDS | GUILD_MESSAGES | MESSAGE_CONTENT
const FATAL_CLOSE_CODES = new Set([4004, 4010, 4011, 4012, 4013, 4014]);
const RESET_SESSION_CODES = new Set([4007, 4009]);

function closeReason(code) {
  if (code === 4004) return 'Bot Tokenが無効です。';
  if (code === 4013) return 'Gateway Intentの指定が不正です。';
  if (code === 4014) return 'MESSAGE_CONTENT IntentをDeveloper Portalで有効にしてください。';
  if (code === 4010) return 'Shardの指定が不正です。';
  if (code === 4011) return 'このBotにはShardが必要です。';
  if (code === 4012) return 'Discord GatewayのAPIバージョンが無効です。';
  return 'Discord Gatewayへの接続が拒否されました。';
}

export function createDiscordGateway(token, {
  WebSocketImpl = globalThis.WebSocket,
  onMessage = () => {},
  onStatus = () => {},
  onError = () => {},
  setTimeoutImpl = globalThis.setTimeout,
  clearTimeoutImpl = globalThis.clearTimeout,
  setIntervalImpl = globalThis.setInterval,
  clearIntervalImpl = globalThis.clearInterval,
  random = Math.random
} = {}) {
  if (typeof token !== 'string' || !token.trim()) throw new TypeError('Bot Tokenが必要です');
  if (typeof WebSocketImpl !== 'function') throw new Error('このブラウザはWebSocketに対応していません');

  let socket = null;
  let closed = false;
  let heartbeatTimer = null;
  let initialHeartbeatTimer = null;
  let reconnectTimer = null;
  let heartbeatInterval = 0;
  let awaitingHeartbeatAck = false;
  let sequence = null;
  let sessionId = null;
  let resumeGatewayUrl = null;
  let reconnectAttempts = 0;
  let reconnectDelayOverride = null;

  const clearHeartbeat = () => {
    if (heartbeatTimer !== null) clearIntervalImpl(heartbeatTimer);
    if (initialHeartbeatTimer !== null) clearTimeoutImpl(initialHeartbeatTimer);
    heartbeatTimer = initialHeartbeatTimer = null;
    heartbeatInterval = 0;
    awaitingHeartbeatAck = false;
  };

  const send = (packet) => {
    if (socket?.readyState !== 1) return false;
    try {
      socket.send(JSON.stringify(packet));
      return true;
    } catch (error) {
      onError(new Error('Discord Gatewayへの送信に失敗しました: ' + String(error?.message || error)), false);
      return false;
    }
  };

  const heartbeat = () => {
    if (closed || socket?.readyState !== 1) return;
    if (awaitingHeartbeatAck) {
      try { socket.close(4000, 'Heartbeat ACK timeout'); } catch { /* close event will handle retry */ }
      return;
    }
    awaitingHeartbeatAck = true;
    send({ op: 1, d: sequence });
  };

  const startHeartbeat = (interval) => {
    clearHeartbeat();
    heartbeatInterval = interval;
    initialHeartbeatTimer = setTimeoutImpl(() => {
      initialHeartbeatTimer = null;
      heartbeat();
      heartbeatTimer = setIntervalImpl(heartbeat, heartbeatInterval);
    }, Math.max(1000, Math.floor(heartbeatInterval * random())));
  };

  const identify = () => send({
    op: 2,
    d: {
      token,
      intents: INTENTS,
      properties: {
        os: typeof navigator !== 'undefined' ? navigator.platform || 'browser' : 'browser',
        browser: 'Metaroom',
        device: 'Metaroom'
      }
    }
  });

  const resume = () => send({
    op: 6,
    d: { token, session_id: sessionId, seq: sequence }
  });

  const scheduleReconnect = (delay) => {
    if (closed || reconnectTimer !== null) return;
    onStatus('reconnecting');
    reconnectTimer = setTimeoutImpl(() => {
      reconnectTimer = null;
      connectSocket();
    }, delay);
  };

  const handlePacket = (source, raw) => {
    if (source !== socket || closed) return;
    let packet;
    try {
      packet = JSON.parse(typeof raw === 'string' ? raw : String(raw));
    } catch {
      onError(new Error('Discord Gatewayから不正なデータを受信しました。'), false);
      return;
    }
    if (Number.isInteger(packet.s)) sequence = packet.s;

    if (packet.op === 10) {
      const interval = Number(packet.d?.heartbeat_interval);
      if (!Number.isFinite(interval) || interval < 1000) {
        onError(new Error('Discord GatewayのHeartbeat間隔が不正です。'), true);
        closed = true;
        try { source.close(4000, 'Invalid heartbeat interval'); } catch { /* ignore */ }
        return;
      }
      startHeartbeat(interval);
      if (sessionId && resumeGatewayUrl && sequence !== null) resume();
      else identify();
      return;
    }
    if (packet.op === 11) {
      awaitingHeartbeatAck = false;
      return;
    }
    if (packet.op === 1) {
      awaitingHeartbeatAck = false;
      heartbeat();
      return;
    }
    if (packet.op === 7) {
      reconnectDelayOverride = 1000;
      try { source.close(4000, 'Gateway requested reconnect'); } catch { scheduleReconnect(1000); }
      return;
    }
    if (packet.op === 9) {
      if (!packet.d) {
        sessionId = null;
        resumeGatewayUrl = null;
        sequence = null;
      }
      reconnectDelayOverride = 1000 + Math.floor(random() * 4000);
      try { source.close(4000, 'Invalid session'); } catch { scheduleReconnect(reconnectDelayOverride); }
      return;
    }
    if (packet.op !== 0) return;

    if (packet.t === 'READY') {
      sessionId = packet.d?.session_id ?? null;
      const resumeUrl = packet.d?.resume_gateway_url;
      resumeGatewayUrl = typeof resumeUrl === 'string' && resumeUrl.startsWith('wss://')
        ? resumeUrl.replace(/\/$/, '')
        : null;
      reconnectAttempts = 0;
      reconnectDelayOverride = null;
      onStatus('ready', packet.d?.user ?? null);
    } else if (packet.t === 'RESUMED') {
      reconnectAttempts = 0;
      reconnectDelayOverride = null;
      onStatus('ready');
    } else if (packet.t === 'MESSAGE_CREATE') {
      try { onMessage(packet.d); }
      catch (error) { onError(new Error('Discordメッセージの処理に失敗しました: ' + String(error?.message || error)), false); }
    }
  };

  const connectSocket = () => {
    if (closed) return;
    clearHeartbeat();
    const url = resumeGatewayUrl
      ? resumeGatewayUrl + (resumeGatewayUrl.includes('?') ? '&' : '?') + 'v=10&encoding=json'
      : GATEWAY_URL;
    onStatus(sessionId ? 'resuming' : 'connecting');
    let next;
    try {
      next = new WebSocketImpl(url);
    } catch (error) {
      onError(new Error('Discord Gatewayを開始できません: ' + String(error?.message || error)), false);
      const delay = reconnectDelayOverride ?? Math.min(60000, 1000 * (2 ** Math.min(reconnectAttempts++, 6)));
      reconnectDelayOverride = null;
      scheduleReconnect(delay);
      return;
    }
    socket = next;
    next.addEventListener('message', (event) => handlePacket(next, event.data));
    next.addEventListener('error', () => onError(new Error('Discord GatewayのWebSocket接続でエラーが発生しました。'), false));
    next.addEventListener('close', (event) => {
      if (socket !== next) return;
      clearHeartbeat();
      socket = null;
      if (closed) return;
      const code = Number(event?.code) || 0;
      if (FATAL_CLOSE_CODES.has(code)) {
        closed = true;
        onStatus('error');
        onError(new Error(closeReason(code)), true);
        return;
      }
      if (RESET_SESSION_CODES.has(code)) {
        sessionId = null;
        resumeGatewayUrl = null;
        sequence = null;
      }
      const delay = reconnectDelayOverride ?? Math.min(60000, 1000 * (2 ** Math.min(reconnectAttempts++, 6)));
      reconnectDelayOverride = null;
      scheduleReconnect(delay);
    });
  };

  connectSocket();
  return {
    disconnect() {
      if (closed) return false;
      closed = true;
      clearHeartbeat();
      if (reconnectTimer !== null) clearTimeoutImpl(reconnectTimer);
      reconnectTimer = null;
      const current = socket;
      socket = null;
      try { current?.close(1000, 'Metaroom disconnected'); } catch { /* already closed */ }
      onStatus('disconnected');
      return true;
    },
    state: () => closed ? 'disconnected' : socket?.readyState === 1 ? 'connected' : 'connecting'
  };
}
