import assert from 'node:assert/strict';
import { test } from 'node:test';
import worldLink from '../src/plugins/world-link/index.js';
import { linkUrl, readArrival } from '../src/plugins/world-link/link-url.js';

test('移る先の URL に着く場所と出発したページを付ける', () => {
  const url = linkUrl({ url: '/other/?a=1', spawn: 'gate' }, { from: 'https://a.example/room/', base: 'https://a.example/room/' });
  assert.equal(url.pathname, '/other/');
  assert.equal(url.searchParams.get('a'), '1');
  assert.equal(url.searchParams.get('metaroom-spawn'), 'gate');
  assert.equal(url.searchParams.get('metaroom-from'), 'https://a.example/room/');
});

test('spawn を省くと付けない', () => {
  const url = linkUrl({ url: 'https://b.example/' }, { base: 'https://a.example/' });
  assert.equal(url.search, '');
});

test('開かれた URL から着いた場所を読む', () => {
  assert.deepEqual(readArrival('?metaroom-spawn=gate&metaroom-from=x'), { spawn: 'gate', from: 'x' });
  assert.equal(readArrival('?a=1'), null);
});

test('rise を付けた出入口は、高さの差が大きい所からは使えない', (t) => {
  const saved = globalThis.window;
  globalThis.window = { location: { search: '' }, addEventListener() {}, removeEventListener() {} };
  t.after(() => { globalThis.window = saved; });
  let action;
  const position = { x: 0, y: 0, z: 0, clone: () => ({}) };
  worldLink({ player: { group: { position } }, links: [{ id: 'a', url: '/', anchor: { x: 0, y: -3, z: 0 }, rise: 0.6 }] }).setup({
    t: (key) => key, hooks: { on() {} }, plugin: () => null, onDispose() {}, register: (_kind, _id, value) => { action = value.action; }
  });
  assert.equal(action(), null);
  position.y = -2.8;
  assert.equal(action().name, '/');
});
