import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStamina, EXHAUSTION_ACTION } from '../plugins/night-hotel/api/index.js';

test('running slows at half stamina and exhaustion stops movement for three seconds', () => {
  const s = createStamina();
  assert.equal(s.speed(4, true), 4.2);
  s.tick(4);
  assert.equal(s.value, 60);
  assert.equal(s.speed(1, true), 3);
  s.tick(1);
  assert.equal(s.speed(5, true), 0);
  assert.equal(s.action.id, EXHAUSTION_ACTION);
  assert.equal(s.takeExhaustion(), true);
  assert.equal(s.takeExhaustion(), false);
  s.tick(2);
  assert.equal(s.speed(0, false), 0);
  s.tick(1);
  assert.equal(s.speed(0, true), 2.15);
  s.tick(3.125, true);
  assert.equal(s.value, 50);
  assert.equal(s.spent, false);
});

test('seated recovery is twice as fast and independent per character', () => {
  const a = createStamina(), b = createStamina();
  for (const s of [a,b]) { s.speed(4,true); s.tick(4); }
  a.tick(1,true); b.tick(1,false);
  assert.equal(a.value,76);
  assert.equal(b.value,68);
  a.reset();
  assert.equal(a.value,100);
  assert.equal(b.value,68);
});
