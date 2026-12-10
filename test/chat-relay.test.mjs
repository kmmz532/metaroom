import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatRelay } from '../src/plugins/chat/chat-relay.js';

function hostRelay(log) {
  return createChatRelay({
    room: {
      selfId: () => 'host',
      isHost: () => true,
      connected: () => true,
      isMember: (id) => id !== 'stranger',
      broadcast: (m, except) => log.push(['broadcast', m, except]),
      send: (c, m) => log.push(['send', c.peer, m])
    },
    myName: () => 'ホスト',
    events: { chat: (id, c) => log.push(['chat', id, c.text]), name: (id, n) => log.push(['name', id, n]) }
  });
}

test('the host relays chat with the sender id and ignores strangers', () => {
  const log = [];
  const relay = hostRelay(log);
  assert.equal(relay.receive({ peer: 'a' }, { type: 'chat', name: '甲', text: ' こんにちは ' }), true);
  assert.deepEqual(log, [
    ['name', 'a', '甲'],
    ['broadcast', { type: 'chat', id: 'a', name: '甲', text: 'こんにちは' }, 'a'],
    ['chat', 'a', 'こんにちは']
  ]);
  log.length = 0;
  relay.receive({ peer: 'stranger' }, { type: 'chat', text: 'x' });
  assert.deepEqual(log, []);
  assert.equal(relay.receive({ peer: 'a' }, { type: 'state' }), false);
});

test('profiles are introduced to later guests and forgotten on leave', () => {
  const log = [];
  const relay = hostRelay(log);
  relay.receive({ peer: 'a' }, { type: 'profile', name: '甲' });
  log.length = 0;
  relay.introduce({ peer: 'b' });
  assert.deepEqual(log, [['send', 'b', { type: 'profile', id: 'a', name: '甲' }]]);
  relay.forget('a');
  assert.equal(relay.nameOf('a'), undefined);
});

test('sending chat reports offline and empty text', () => {
  const relay = createChatRelay({
    room: { selfId: () => null, isHost: () => false, connected: () => false, broadcast() {} },
    myName: () => ''
  });
  assert.deepEqual(relay.sendChat('  '), { error: 'empty' });
  assert.deepEqual(relay.sendChat('a'), { error: 'offline' });
});
