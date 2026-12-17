import assert from 'node:assert/strict';
import { test } from 'node:test';

const SOURCE = 'https://a.example';
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value)
};
const { encodeCarry, decodeCarry } = await import('../src/carry.js');
const hash = encodeCarry({ volume: 0.3, quality: 'broken', list: [{ id: 'b' }], name: '架空の名前' });

// 引き継ぎはモジュールの読み込み時に受け取るため、開かれたページの状態を先に用意する
let replaced = null;
globalThis.location = { hash, origin: 'https://b.example', pathname: '/room/', search: '?a=1' };
globalThis.history = { state: null, replaceState: (_state, _title, url) => (replaced = url) };
globalThis.document = {
  referrer: `${SOURCE}/`,
  querySelector: (selector) => (selector.includes('trusted') ? { getAttribute: () => SOURCE } : null)
};
// prefs.js が読む ./carry.js を、ページのある状態で読み直させる
const { registerHooks } = await import('node:module');
registerHooks?.({
  resolve: (specifier, context, next) => {
    const result = next(specifier, context);
    return specifier === './carry.js' ? { ...result, url: `${result.url}?page` } : result;
  }
});
const { loadPref } = await import('../src/prefs.js');

test('信頼するオリジンか同じオリジンから来たときだけ読む', () => {
  const read = (referrer, trusted = []) => decodeCarry(hash, { referrer, origin: 'https://b.example', trusted });
  assert.equal(read(`${SOURCE}/x`), null);
  assert.equal(read(''), null);
  assert.equal(read('https://a.example.evil.example/', [SOURCE]), null);
  assert.deepEqual(read(`${SOURCE}/x`, [SOURCE]).values.name, '架空の名前');
  assert.equal(read('https://b.example/').from, 'https://b.example');
  assert.equal(decodeCarry('#metaroom-carry=%', { referrer: SOURCE, trusted: [SOURCE] }), null);
  assert.equal(decodeCarry('#room=1', { referrer: SOURCE, trusted: [SOURCE] }), null);
});

test('長すぎるときは大きい値から除く', () => {
  const short = encodeCarry({ small: 1, large: 'x'.repeat(500), none: undefined }, 100);
  assert.deepEqual(decodeCarry(short, { referrer: SOURCE, trusted: [SOURCE] }).values, { small: 1 });
});

test('アプリの保存名で受け取り、検証して保存する', { skip: !registerHooks }, () => {
  assert.equal(replaced, '/room/?a=1');
  store.set('metaroom:sample:list', '[{"id":"a"}]');
  assert.equal(loadPref('sample:volume', 1, (v) => v <= 1, { share: 'volume' }), 0.3);
  assert.equal(store.get('metaroom:sample:volume'), '0.3');
  assert.equal(loadPref('quality', 'auto', (v) => v === 'auto', { share: 'quality' }), 'auto');
  const merge = (current, carried) => [...current, ...carried];
  assert.deepEqual(loadPref('sample:list', [], Array.isArray, { share: 'list', merge }), [{ id: 'a' }, { id: 'b' }]);
  // 受け取るのは 1 度だけ
  assert.equal(loadPref('sample:list', [], Array.isArray, { share: 'list', merge }).length, 2);
});
