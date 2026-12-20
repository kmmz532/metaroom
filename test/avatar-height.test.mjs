import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampAvatarHeightScale,
  scaledAvatarHeight,
  MIN_AVATAR_HEIGHT_SCALE,
  MAX_AVATAR_HEIGHT_SCALE
} from '../src/avatar/avatar-height.js';

test('身長倍率を安全な範囲に収める', () => {
  assert.equal(clampAvatarHeightScale(0.1), MIN_AVATAR_HEIGHT_SCALE);
  assert.equal(clampAvatarHeightScale(2), MAX_AVATAR_HEIGHT_SCALE);
  assert.equal(clampAvatarHeightScale(Number.NaN), 1);
  assert.equal(clampAvatarHeightScale(null), 1);
  assert.equal(clampAvatarHeightScale('1.2'), 1);
  assert.equal(clampAvatarHeightScale(1.2376), 1.238);
});

test('身長はモデルの基準身長に対する倍率で求める', () => {
  assert.equal(scaledAvatarHeight(1.56, 1), 1.56);
  assert.ok(Math.abs(scaledAvatarHeight(1.56, 1.25) - 1.95) < 1e-9);
});

test('身長メニューの1段階はモデルの元の身長に関係なく約5cm', () => {
  for (const base of [1.2, 1.56, 1.8, 2.1]) {
    const next = clampAvatarHeightScale(1 + 0.05 / base);
    const difference = scaledAvatarHeight(base, next) - scaledAvatarHeight(base, 1);
    assert.ok(Math.abs(difference - 0.05) < 0.001, `${base} m model changed by ${difference} m`);
  }
});
