import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createWebhookPayload,
  isDiscordWebhookUrl,
  normalizeDiscordWebhookUrl,
  postDiscordWebhook
} from '../plugins/discord-link/webhook.js';
import { createDiscordConfig } from '../plugins/discord-link/config.js';
import discordLink from '../plugins/discord-link/index.js';

const VALID_URL = 'https://discord.com/api/webhooks/123456789012345678/abc_DEF-123';

function createStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    clear() { values.clear(); }
  };
}

test('accepts only HTTPS Discord webhook URLs', () => {
  assert.equal(isDiscordWebhookUrl(VALID_URL), true);
  assert.equal(isDiscordWebhookUrl('https://discordapp.com/api/webhooks/123/token'), true);
  assert.equal(isDiscordWebhookUrl('http://discord.com/api/webhooks/123/token'), false);
  assert.equal(isDiscordWebhookUrl('https://example.com/api/webhooks/123/token'), false);
  assert.equal(isDiscordWebhookUrl('https://discord.com/channels/123/456'), false);
  assert.equal(isDiscordWebhookUrl('https://discord.com/api/webhooks/123/token?wait=true'), false);
  assert.equal(normalizeDiscordWebhookUrl(`${VALID_URL}/`), VALID_URL);
});

test('payload disables mentions and limits content length', () => {
  const payload = createWebhookPayload('@everyone hello');
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.equal(payload.content, '@everyone hello');
  assert.equal(createWebhookPayload('x'.repeat(2100)).content.length, 2000);
  assert.throws(() => createWebhookPayload('  '), /must not be empty/);
});

test('posts multipart payload without a CORS preflight', async () => {
  let request;
  const result = await postDiscordWebhook(VALID_URL, 'hello', {
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { type: 'opaque', status: 0 };
    }
  });

  assert.deepEqual(result, { dispatched: true });
  assert.equal(request.url, VALID_URL);
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.mode, 'no-cors');
  assert.equal(request.options.body.get('payload_json'), JSON.stringify({
    content: 'hello',
    allowed_mentions: { parse: [] }
  }));
});

test('rejects invalid URLs before issuing a request', async () => {
  let called = false;
  await assert.rejects(
    postDiscordWebhook('https://example.com/hook', 'hello', {
      fetchImpl: async () => { called = true; }
    }),
    /Invalid Discord webhook URL/
  );
  assert.equal(called, false);
});

test('webhook config is temporary by default and persists only after explicit opt-in', () => {
  const oldStorage = globalThis.localStorage;
  const storage = createStorage();
  globalThis.localStorage = storage;
  try {
    const temporary = createDiscordConfig();
    assert.equal(temporary.persistence(), 'temporary');
    temporary.setWebhookUrl(VALID_URL);
    assert.equal(storage.getItem('metaroom:discord-link:v1'), null);

    temporary.setPersistence('permanent');
    assert.notEqual(storage.getItem('metaroom:discord-link:v1'), null);

    const restored = createDiscordConfig();
    assert.equal(restored.persistence(), 'permanent');
    assert.equal(restored.get().webhookUrl, VALID_URL);

    restored.setPersistence('temporary');
    assert.equal(storage.getItem('metaroom:discord-link:v1'), 'null');
    assert.equal(createDiscordConfig().get().webhookUrl, null);
  } finally {
    globalThis.localStorage = oldStorage;
  }
});

test('registers slash command, exposes help in suggestions, and forwards host-side events', async () => {
  const oldStorage = globalThis.localStorage;
  globalThis.localStorage = createStorage();
  const listeners = new Map();
  const filters = new Map();
  const emitted = [];
  let command;
  const requests = [];
  const multiplayer = {
    isConnected: () => true,
    isHost: () => true,
    selfName: () => 'Host',
    memberLabel: (id) => id === 'guest-id' ? 'Guest' : id,
    inviteUrl: () => 'https://example.test/#join=ABCDEFGH'
  };
  const hooks = {
    on(name, fn) {
      const set = listeners.get(name) ?? new Set();
      set.add(fn);
      listeners.set(name, set);
      return () => set.delete(fn);
    },
    filter(name, fn) {
      const set = filters.get(name) ?? new Set();
      set.add(fn);
      filters.set(name, set);
      return () => set.delete(fn);
    },
    emit(name, ...args) {
      for (const fn of listeners.get(name) ?? []) fn(...args);
    },
    applyFilters(name, value, ...args) {
      let result = value;
      for (const fn of filters.get(name) ?? []) result = fn(result, ...args);
      return result;
    }
  };
  const context = {
    hooks,
    plugin: (id) => id === 'multiplayer' ? multiplayer : null,
    register(type, id, definition) {
      assert.equal(type, 'slash-command');
      assert.equal(id, 'discord');
      command = definition;
    },
    onDispose(fn) { emitted.push(fn); },
    ui: { showToast(message) { emitted.push(message); } }
  };

  try {
    discordLink({
      fetchImpl: async (url, options) => {
        requests.push({ url, payload: JSON.parse(options.body.get('payload_json')) });
        return { type: 'opaque', status: 0 };
      }
    }).setup(context);

    assert.ok(command);
    const suggestions = command.suggest();
    assert.ok(suggestions.some(({ id }) => id === 'help'));
    const replies = [];
    await command.run('help', { reply: (message) => replies.push(message) });
    assert.ok(replies[0].includes('/discord help'));
    await command.run(`set ${VALID_URL}`, { reply: (message) => replies.push(message) });
    hooks.emit('chat:send', 'hello');
    hooks.applyFilters('chat:receive', { name: 'Guest', text: 'hi from guest' }, 'guest-id');
    hooks.emit('multiplayer:session-open', { inviteUrl: multiplayer.inviteUrl() });
    hooks.emit('multiplayer:member-join', { id: 'guest-id', name: 'Guest' });
    hooks.emit('multiplayer:member-leave', { id: 'guest-id', name: 'Guest' });
    hooks.emit('multiplayer:session-close', { inviteUrl: multiplayer.inviteUrl(), durationMs: 65000 });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const contents = requests.map((request) => request.payload.content);
    assert.ok(contents.some((text) => text.includes('Host:') && text.includes('hello')));
    assert.ok(contents.some((text) => text.includes('Guest:') && text.includes('hi from guest')));
    assert.ok(contents.some((text) => text.includes('開始しました') && text.includes('join=ABCDEFGH')));
    assert.ok(contents.some((text) => text.includes('Guest が参加しました')));
    assert.ok(contents.some((text) => text.includes('Guest が退出しました')));
    assert.ok(contents.some((text) => text.includes('終了しました') && text.includes('1分5秒')));
    assert.equal(replies.length, 2);
  } finally {
    for (const dispose of emitted.filter((item) => typeof item === 'function')) dispose();
    globalThis.localStorage = oldStorage;
  }
});
