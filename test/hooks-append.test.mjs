import assert from 'node:assert/strict';
import test from 'node:test';
import { createHooks } from '../src/plugins.js';

test('append は、優先度と登録の順に一覧へ足す', () => {
  const hooks = createHooks();
  hooks.append('demo:list', ['b']);
  hooks.filter('demo:list', (list) => list.map((item) => item.toUpperCase()), { priority: 1 });
  const off = hooks.append('demo:list', (suffix) => (suffix ? [`c${suffix}`] : null), { priority: 2 });
  hooks.append('demo:list', ['first'], { priority: -1 });
  assert.deepEqual(hooks.applyFilters('demo:list', ['a'], '1'), ['A', 'FIRST', 'B', 'c1']);
  assert.deepEqual(hooks.applyFilters('demo:list', ['a']), ['A', 'FIRST', 'B']);
  off();
  assert.deepEqual(hooks.applyFilters('demo:list', [], '1'), ['FIRST', 'B']);
  assert.throws(() => hooks.append('demo:list', 'x'), TypeError);
});

test('append は、渡された配列と filter が返した配列を書き換えない', () => {
  const hooks = createHooks();
  const given = ['a'], replaced = ['r'];
  hooks.append('demo:list', ['b']);
  hooks.filter('demo:list', () => replaced);
  hooks.append('demo:list', ['c']);
  hooks.append('demo:list', ['d']);
  assert.deepEqual(hooks.applyFilters('demo:list', given), ['r', 'c', 'd']);
  assert.deepEqual([given, replaced], [['a'], ['r']]);
});

test('append の登録が多くても、一覧全体を写すのは1回だけ', () => {
  const hooks = createHooks();
  for (let i = 0; i < 500; i++) hooks.append('demo:list', [i]);
  let reads = 0;
  const given = { length: 1, *[Symbol.iterator]() { reads++; yield 'a'; } };
  assert.equal(hooks.applyFilters('demo:list', given).length, 501);
  assert.equal(reads, 1);
});
