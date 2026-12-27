import assert from 'node:assert/strict';
import test from 'node:test';
import discordLink, {
  DISCORD_LINK_EVENT,
  normalizeDiscordMessage
} from '../plugins/discord-link/index.js';

const CHANNEL_ID = '12345678901234567';
const BASE_MESSAGE = {
  id: '23456789012345678',
  guild_id: '34567890123456789',
  channel_id: CHANNEL_ID,
  content: 'こんにちは',
  author: { username: 'Alice', global_name: 'Alice', bot: false }
};

class FakeWebSocket {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.readyState = 1;
    this.sent = [];
    this.listeners = new Map();
    FakeWebSocket.instances.push(this);
  }
  addEventListener(type, listener) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  emit(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  receive(packet) {
    this.emit('message', { data: JSON.stringify(packet) });
  }
  send(value) {
    this.sent.push(JSON.parse(value));
  }
  close(code = 1000, reason = '') {
    this.readyState = 3;
    this.emit('close', { code, reason });
  }
}

function fakeTimers() {
  let nextId = 0;
  const callbacks = new Map();
  return {
    setTimeout(fn) { const id = ++nextId; callbacks.set(id, fn); return id; },
    clearTimeout(id) { callbacks.delete(id); },
    setInterval(fn) { const id = ++nextId; callbacks.set(id, fn); return id; },
    clearInterval(id) { callbacks.delete(id); }
  };
}

function createHooks() {
  const listeners = new Map();
  const emitted = [];
  return {
    emitted,
    on(name, fn) {
      const set = listeners.get(name) ?? new Set();
      set.add(fn);
      listeners.set(name, set);
      return () => set.delete(fn);
    },
    filter(name, fn) {
      const set = listeners.get(name) ?? new Set();
      set.add(fn);
      listeners.set(name, set);
      return () => set.delete(fn);
    },
    emit(name, ...args) {
      emitted.push([name, ...args]);
      for (const fn of listeners.get(name) ?? []) fn(...args);
    }
  };
}

test('only forwards text messages from the configured guild channel and ignores bots/webhooks', () => {
  assert.deepEqual(normalizeDiscordMessage(BASE_MESSAGE, CHANNEL_ID), {
    id: BASE_MESSAGE.id,
    name: 'Alice',
    text: 'こんにちは'
  });
  assert.equal(normalizeDiscordMessage({ ...BASE_MESSAGE, channel_id: '99999999999999999' }, CHANNEL_ID), null);
  assert.equal(normalizeDiscordMessage({ ...BASE_MESSAGE, author: { ...BASE_MESSAGE.author, bot: true } }, CHANNEL_ID), null);
  assert.equal(normalizeDiscordMessage({ ...BASE_MESSAGE, webhook_id: '45678901234567890' }, CHANNEL_ID), null);
  assert.equal(normalizeDiscordMessage({ ...BASE_MESSAGE, content: '  ' }, CHANNEL_ID), null);
  assert.equal(normalizeDiscordMessage({ ...BASE_MESSAGE, guild_id: null }, CHANNEL_ID), null);
});

test('the host relays Bot messages to Metaroom participants without echoing them to chat:send', () => {
  FakeWebSocket.instances = [];
  const timers = fakeTimers();
  const hooks = createHooks();
  const shown = [];
  const registered = [];
  const multiplayer = {
    isConnected: () => true,
    isHost: () => true,
    hostId: () => 'host-id'
  };
  const context = {
    hooks,
    plugin(id) {
      if (id === 'multiplayer') return multiplayer;
      if (id === 'chat') return { overlay: { show: (message) => shown.push(message) } };
      return null;
    },
    register(type, id, definition) { registered.push({ type, id, definition }); },
    settings: { addSection() {}, open() {}, show() {} },
    ui: { showToast() {} },
    onDispose() {}
  };
  const api = discordLink({
    WebSocketImpl: FakeWebSocket,
    gatewayOptions: {
      setTimeoutImpl: timers.setTimeout,
      clearTimeoutImpl: timers.clearTimeout,
      setIntervalImpl: timers.setInterval,
      clearIntervalImpl: timers.clearInterval
    }
  }).setup(context);

  try {
    assert.equal(api.connectBot('bot-token', CHANNEL_ID), true);
    const socket = FakeWebSocket.instances[0];
    socket.receive({ op: 10, d: { heartbeat_interval: 45000 } });
    socket.receive({ op: 0, t: 'READY', s: 1, d: { session_id: 's', user: { username: 'BridgeBot' } } });
    socket.receive({ op: 0, t: 'MESSAGE_CREATE', s: 2, d: BASE_MESSAGE });
    socket.receive({ op: 0, t: 'MESSAGE_CREATE', s: 3, d: BASE_MESSAGE });

    assert.equal(registered[0].id, 'discord');
    assert.equal(shown.length, 1);
    assert.deepEqual(shown[0], {
      name: 'Discord / Alice',
      text: 'こんにちは',
      kind: 'chat'
    });
    const relay = hooks.emitted.find(([name]) => name === 'multiplayer:send');
    assert.equal(relay[1], DISCORD_LINK_EVENT);
    assert.equal(relay[2].text, 'こんにちは');
    assert.equal(hooks.emitted.some(([name]) => name === 'chat:send'), false);
    assert.equal(api.isBotConnected(), true);
  } finally {
    api.disconnectBot();
  }
});

test('disconnects the host Bot when the multiplayer session closes without a Webhook configured', () => {
  FakeWebSocket.instances = [];
  const timers = fakeTimers();
  const hooks = createHooks();
  const multiplayer = {
    isConnected: () => true,
    isHost: () => true,
    hostId: () => 'host-id'
  };
  const api = discordLink({
    WebSocketImpl: FakeWebSocket,
    gatewayOptions: {
      setTimeoutImpl: timers.setTimeout,
      clearTimeoutImpl: timers.clearTimeout,
      setIntervalImpl: timers.setInterval,
      clearIntervalImpl: timers.clearInterval
    }
  }).setup({
    hooks,
    plugin: (id) => id === 'multiplayer' ? multiplayer : null,
    register() {},
    settings: { addSection() {} },
    ui: { showToast() {} },
    onDispose() {}
  });

  try {
    assert.equal(api.connectBot('test-bot-token', CHANNEL_ID), true);
    const socket = FakeWebSocket.instances[0];
    socket.receive({ op: 10, d: { heartbeat_interval: 45000 } });
    socket.receive({ op: 0, t: 'READY', s: 1, d: { session_id: 'session', user: { username: 'BridgeBot' } } });
    assert.equal(api.isBotConnected(), true);

    hooks.emit('multiplayer:session-close', { durationMs: 1000 });

    assert.equal(api.isBotConnected(), false);
    assert.equal(socket.readyState, 3);
    assert.match(api.status(), /Webhook送信: 未設定/);
  } finally {
    api.disconnectBot();
  }
});

test('guests accept Bot relay messages only when they came from the current host', () => {
  const hooks = createHooks();
  const shown = [];
  const multiplayer = {
    isConnected: () => true,
    isHost: () => false,
    hostId: () => 'host-id'
  };
  discordLink({ WebSocketImpl: FakeWebSocket }).setup({
    hooks,
    plugin: (id) => id === 'multiplayer'
      ? multiplayer
      : { overlay: { show: (message) => shown.push(message) } },
    register() {},
    settings: { addSection() {} },
    onDispose() {}
  });
  const payload = { id: BASE_MESSAGE.id, name: 'Alice', text: 'Discordから' };

  hooks.emit('multiplayer:event', DISCORD_LINK_EVENT, payload, { id: 'guest-id' });
  assert.equal(shown.length, 0);
  hooks.emit('multiplayer:event', DISCORD_LINK_EVENT, payload, { id: 'host-id' });
  assert.deepEqual(shown, [{
    name: 'Discord / Alice',
    text: 'Discordから',
    kind: 'chat'
  }]);
});
