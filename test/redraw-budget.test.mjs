import test from 'node:test';
import assert from 'node:assert/strict';
import { createRedrawBudget } from '../src/redraw-budget.js';

// 1 回 cost ms かかる描画を、60 fps で seconds 秒続けたときの回数
function count(cost, { seconds = 10, minimum = 0, ...options } = {}) {
  let time = 0;
  let drawn = 0;
  const budget = createRedrawBudget({ now: () => time, ...options });
  while (time < seconds * 1000) {
    const before = time;
    if (budget.run(() => (time += typeof cost === 'function' ? cost(drawn) : cost), minimum)) drawn++;
    time = Math.max(time, before + 1000 / 60);
  }
  return drawn;
}

test('a cheap redraw runs on every frame', () => {
  assert.ok(count(1) >= 590);
});
test('an expensive redraw stays within its share of the time', () => {
  const drawn = count(20, { share: 0.1 });
  assert.ok(drawn * 20 <= 10_000 * 0.11, `${drawn} redraws`);
  assert.ok(drawn > 35);
});
test('the interval never exceeds the longest one', () => {
  assert.ok(count(200, { longest: 250 }) >= 35);
});
test('the minimum interval is respected even when the redraw is free', () => {
  const drawn = count(0, { minimum: 100 });
  assert.ok(drawn <= 100 && drawn >= 80, `${drawn} redraws`);
});
test('a slow first redraw does not delay the following ones', () => {
  assert.ok(count((n) => (n === 0 ? 400 : 1)) >= 550);
});
