import assert from 'node:assert/strict';
import test from 'node:test';
import { applyIgnores } from '../scripts/overlap-ignore.mjs';

const found = [{ kind: 'face', at: [1, 2, 3] }, { kind: 'sign', at: [5, 2, 3] }];

test('意図した重なりだけを除き、該当のない除外を報告する', () => {
  const near = { room: 'a', at: [1.1, 2, 3], reason: '重ねた飾り' };
  const stale = { room: 'a', at: [9, 9, 9], reason: '以前の飾り' };
  const other = { room: 'b', at: [5, 2, 3], reason: '別の部屋' };
  const result = applyIgnores('a', found, [near, stale, other]);
  assert.deepEqual(result.issues, [found[1]]);
  assert.equal(result.ignored, 1);
  assert.deepEqual(result.unused, [stale]);
});

test('範囲と種類で除外を指定できる', () => {
  const area = { room: 'a', kind: 'sign', min: [0, 0, 0], max: [6, 6, 6], reason: '回転するリール' };
  assert.deepEqual(applyIgnores('a', found, [area]).issues, [found[0]]);
  assert.throws(() => applyIgnores('a', found, [{ room: 'a', min: [0, 0, 0], reason: '範囲の不足' }]));
});

test('理由のない除外は受け付けない', () => {
  assert.throws(() => applyIgnores('a', found, [{ room: 'a', at: [1, 2, 3] }]));
});
