import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../plugins/night-hotel/api/index.js';
import { createStamina as legacyStamina } from '../plugins/night-hotel/stamina.js';
import { createHostWatch as legacyWatch } from '../plugins/night-hotel/connection-watch.js';
import { failureFrame as legacyFailure } from '../plugins/night-hotel/failure-sequence.js';
import { clearApproach as legacyApproach } from '../plugins/night-hotel/interaction-assist.js';

test('shared API and compatibility entry points use the same implementations', () => {
  assert.equal(api.createStamina, legacyStamina);
  assert.equal(api.createHostWatch, legacyWatch);
  assert.equal(api.failureFrame, legacyFailure);
  assert.equal(api.clearApproach, legacyApproach);
});
test('stamina is isolated per game and may use a registered game-specific action id', () => {
  const hotel = api.createStamina();
  const other = api.createStamina({ actionId: 'other-exhaustion' });
  other.fright();
  assert.equal(other.action.id, 'other-exhaustion');
  assert.equal(hotel.value, 100);
  assert.equal(hotel.action, null);
  hotel.fright();
  assert.equal(hotel.action.id, api.EXHAUSTION_ACTION);
  assert.equal(hotel.exhausted, api.EXHAUSTION_SECONDS);
});
test('failure timeline is independent of a world and respects reduced motion', () => {
  assert.equal(api.failureFrame(0).stage, 'attack');
  assert.equal(api.failureFrame(3.4).ready, true);
  assert.equal(api.failureFrame(1.79, true).ready, false);
  assert.equal(api.failureFrame(1.8, true).ready, true);
});
test('an interaction requires a nearby unobstructed target', () => {
  const at = { x: 0, z: 0 };
  const target = { x: 1, z: 0 };
  const wall = { minX: .45, maxX: .55, minZ: -.4, maxZ: .4 };
  assert.equal(api.shortApproach(at, target, 1.45), true);
  assert.equal(api.clearApproach(at, target, [wall]), false);
  assert.equal(api.clearApproach(at, target, []), true);
  assert.equal(api.shortApproach(at, { x: 2, z: 0 }, 1.45), false);
});
