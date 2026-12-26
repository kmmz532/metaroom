// プリセットの保存先。同じサイトのワールドで共用し、ワールドごとに分けて保存していたものも見えることを確かめる
import assert from 'node:assert/strict';
import test from 'node:test';

const store = new Map();
globalThis.localStorage = new Proxy({
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => void store.set(key, String(value)),
  removeItem: (key) => void store.delete(key)
}, { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
const { findPrefs, loadPref, resetPrefs, savePref } = await import('../src/prefs.js');

test('共用の設定は、ワールドごとの設定と分けて保存し、初期値に戻しても残る', () => {
  savePref('looks', ['a'], { common: true });
  loadPref('looks', [], undefined, { common: true });
  loadPref('volume', 1);
  savePref('volume', 2);
  assert.deepEqual(loadPref('looks', []), []);
  resetPrefs();
  assert.equal(store.has('metaroom:volume'), false);
  assert.deepEqual(loadPref('looks', [], undefined, { common: true }), ['a']);
});

test('ほかのワールドが保存した値を、名前の末尾で探せる', () => {
  store.set('metaroom:sample:avatar-custom-presets', '[1]');
  store.set('clubroom:avatar-custom-presets', '[2]');
  store.set('broken:avatar-custom-presets', '{');
  store.set('metaroom-common:avatar-custom-presets', '[3]');
  assert.deepEqual(findPrefs('avatar-custom-presets'),
    { 'metaroom:sample:avatar-custom-presets': [1], 'clubroom:avatar-custom-presets': [2] });
});
