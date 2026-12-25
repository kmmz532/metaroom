import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LOBBY_CEILING, LOBBY_FLOOR_Y, MEZZANINE, STAIR,
  secondFloorColliders, stairSteps, stepHeight
} from '../rooms/lobby/second-floor.js';

test('lobby stairs rise in climbable steps to the second floor', () => {
  assert.ok(stepHeight <= 0.12, `step ${stepHeight} exceeds climbable 0.12`);
  const steps = stairSteps();
  assert.equal(steps.length, STAIR.steps);
  assert.ok(Math.abs(steps.at(-1).topY - LOBBY_FLOOR_Y) < 1e-9);
  for (let i = 1; i < steps.length; i++) {
    assert.ok(Math.abs(steps[i].topY - steps[i - 1].topY - stepHeight) < 1e-9);
    assert.ok(steps[i].centerZ < steps[i - 1].centerZ);
  }
  assert.ok(LOBBY_CEILING - LOBBY_FLOOR_Y >= 2.4, 'second floor headroom');
});

test('mezzanine does not cover the stair lane and rails pass underneath', () => {
  const colliders = secondFloorColliders();
  const mezz = colliders.find((c) => c.id === 'lobby-mezzanine');
  assert.ok(mezz.maxX <= STAIR.centerX - STAIR.width / 2 + 1e-9);
  assert.equal(mezz.topY, LOBBY_FLOOR_Y);
  assert.ok(mezz.minY > 2.2, 'walkable underneath');
  const rail = colliders.find((c) => c.id === 'lobby-mezzanine-rail');
  assert.equal(rail.minY, LOBBY_FLOOR_Y);
  assert.ok(rail.topY > LOBBY_FLOOR_Y + 0.8);
  assert.equal(MEZZANINE.topY, LOBBY_FLOOR_Y);
  // 階段本体のコライダーは stairs プラグイン側（test/stairs-plugin.test.mjs）
  assert.ok(!colliders.some((c) => c.id.startsWith('lobby-stair-')));
});
