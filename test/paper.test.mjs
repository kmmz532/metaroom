import assert from 'node:assert/strict';
import test from 'node:test';
import { wrapLines } from '../src/world/paper.js';

const measure = (part) => part.length * 10;

test('紙の幅に合わせて改行し、改行の指定と空行を保つ', () => {
  assert.deepEqual(wrapLines('始発は五時です\n\n以上', 50, measure), ['始発は五時', 'です', '', '以上']);
});

test('英単語を途中で分けず、句読点を行の先頭に置かない', () => {
  assert.deepEqual(wrapLines('go to gate', 60, measure), ['go to ', 'gate']);
  assert.deepEqual(wrapLines('駅を出る。次', 40, measure), ['駅を出る。', '次']);
});

test('紙の幅より長い語は、文字ごとに分ける', () => {
  assert.deepEqual(wrapLines('abcdefgh', 30, measure), ['abc', 'def', 'gh']);
});
