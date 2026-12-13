import assert from 'node:assert/strict';
import { test } from 'node:test';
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
