import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldAutoHost } from '../src/multiplayer/auto-host.js';

test('設定が無効ならルームを作成しない', () => {
  assert.equal(shouldAutoHost(false, {}), false);
});

test('join の指定がなければルームを作成する', () => {
  assert.equal(shouldAutoHost(true, { search: '?room=a', hash: '#metaroom-carry=abc' }), true);
});

test('join の指定があればルームを作成しない', () => {
  for (const location of [{ hash: '#join=ABCDEFGH' }, { hash: '#foo=1&join=x' }, { search: '?join=ABCDEFGH' }])
    assert.equal(shouldAutoHost(true, location), false);
});
