import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiscordGateway } from '../plugins/discord-link/gateway.js';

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
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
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
    callbacks,
    setTimeout(fn) { const id = ++nextId; callbacks.set(id, fn); return id; },
    clearTimeout(id) { callbacks.delete(id); },
    setInterval(fn) { const id = ++nextId; callbacks.set(id, fn); return id; },
    clearInterval(id) { callbacks.delete(id); },
    runNext() {
      const entry = callbacks.entries().next().value;
      if (!entry) return false;
      callbacks.delete(entry[0]);
      entry[1]();
      return true;
    }
  };
}

test('opens the Discord Gateway, identifies with only required intents and receives messages', () => {
  FakeWebSocket.instances = [];
  const timers = fakeTimers();
  const received = [];
  const statuses = [];
  const errors = [];
  const client = createDiscordGateway('test-bot-token', {
    WebSocketImpl: FakeWebSocket,
    setTimeoutImpl: timers.setTimeout,
    clearTimeoutImpl: timers.clearTimeout,
    setIntervalImpl: timers.setInterval,
    clearIntervalImpl: timers.clearInterval,
    random: () => 0,
    onMessage: (message) => received.push(message),
    onStatus: (status, user) => statuses.push([status, user?.username ?? null]),
    onError: (error) => errors.push(error.message)
  });

  const socket = FakeWebSocket.instances[0];
  assert.match(socket.url, /^wss:\/\/gateway\.discord\.gg\//);
  socket.receive({ op: 10, d: { heartbeat_interval: 45000 } });

  const identify = socket.sent.find((packet) => packet.op === 2);
  assert.equal(identify.d.token, 'test-bot-token');
  assert.equal(identify.d.intents, (1 << 0) | (1 << 9) | (1 << 15));
  assert.equal(identify.d.properties.browser, 'Metaroom');

  socket.receive({
    op: 0, t: 'READY', s: 1,
    d: { session_id: 'session-1', resume_gateway_url: 'wss://gateway.discord.gg', user: { username: 'MetaroomBot' } }
  });
  socket.receive({
    op: 0, t: 'MESSAGE_CREATE', s: 2,
    d: { id: 'message-1', channel_id: '12345678901234567', content: 'hello' }
  });

  assert.deepEqual(statuses, [['connecting', null], ['ready', 'MetaroomBot']]);
  assert.equal(received.length, 1);
  assert.equal(received[0].content, 'hello');
  assert.deepEqual(errors, []);
  client.disconnect();
  assert.equal(client.state(), 'disconnected');
});

test('resumes an existing session after the Gateway requests reconnect', () => {
  FakeWebSocket.instances = [];
  const timers = fakeTimers();
  createDiscordGateway('test-bot-token', {
    WebSocketImpl: FakeWebSocket,
    setTimeoutImpl: timers.setTimeout,
    clearTimeoutImpl: timers.clearTimeout,
    setIntervalImpl: timers.setInterval,
    clearIntervalImpl: timers.clearInterval,
    random: () => 0
  });
  const first = FakeWebSocket.instances[0];
  first.receive({ op: 10, d: { heartbeat_interval: 45000 } });
  first.receive({
    op: 0, t: 'READY', s: 10,
    d: { session_id: 'resume-session', resume_gateway_url: 'wss://gateway-us-east1-b.discord.gg' }
  });
  first.receive({ op: 7, d: null });
  assert.equal(timers.runNext(), true);

  assert.equal(FakeWebSocket.instances.length, 2);
  const second = FakeWebSocket.instances[1];
  assert.match(second.url, /^wss:\/\/gateway-us-east1-b\.discord\.gg(?:\/|\?)/);
  second.receive({ op: 10, d: { heartbeat_interval: 45000 } });
  const resume = second.sent.find((packet) => packet.op === 6);
  assert.deepEqual(resume.d, { token: 'test-bot-token', session_id: 'resume-session', seq: 10 });
});

test('stops permanently when Discord rejects the privileged message content intent', () => {
  FakeWebSocket.instances = [];
  const timers = fakeTimers();
  const errors = [];
  const statuses = [];
  createDiscordGateway('test-bot-token', {
    WebSocketImpl: FakeWebSocket,
    setTimeoutImpl: timers.setTimeout,
    clearTimeoutImpl: timers.clearTimeout,
    setIntervalImpl: timers.setInterval,
    clearIntervalImpl: timers.clearInterval,
    onStatus: (status) => statuses.push(status),
    onError: (error, fatal) => errors.push([error.message, fatal])
  });
  FakeWebSocket.instances[0].close(4014, 'Disallowed intent');

  assert.equal(statuses.at(-1), 'error');
  assert.equal(errors.length, 1);
  assert.equal(errors[0][1], true);
  assert.match(errors[0][0], /MESSAGE_CONTENT/);
});
