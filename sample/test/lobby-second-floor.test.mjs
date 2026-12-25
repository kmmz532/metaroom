import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LANDING, LOBBY_CEILING, LOBBY_FLOOR_Y, MEZZANINE, STAIR, STAIRWELL_RAIL,
  secondFloorColliders, stairSteps, stepHeight
} from '../rooms/lobby/second-floor.js';
import { HOTEL_ENTRANCE } from '../rooms/lobby/doorway.js';
import { DOOR_OPENING } from '../rooms/doorway.js';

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

test('hotel door is clear of the stair lane', () => {
  const doorMinX = HOTEL_ENTRANCE.x - DOOR_OPENING.width / 2;
  const doorMaxX = HOTEL_ENTRANCE.x + DOOR_OPENING.width / 2;
  const stairMinX = STAIR.centerX - STAIR.width / 2;
  assert.ok(doorMaxX < stairMinX, `door ${doorMinX}..${doorMaxX} overlaps stair lane from ${stairMinX}`);
  assert.equal(HOTEL_ENTRANCE.x, 0, 'door centred on the rug axis');
});

test('stairwell rail joins the mezzanine rail to the stair handrail', () => {
  // 区間の両端が、メザニン南縁の角と階段上端（踊り場の南縁）に一致する
  assert.equal(STAIRWELL_RAIL.x, STAIR.centerX - STAIR.width / 2);
  assert.equal(STAIRWELL_RAIL.maxZ, MEZZANINE.maxZ);
  assert.equal(STAIRWELL_RAIL.minZ, LANDING.maxZ);
  const rail = secondFloorColliders().find((c) => c.id === 'lobby-stairwell-rail');
  assert.ok(rail, 'stairwell rail collider exists');
  assert.equal(rail.minZ, STAIRWELL_RAIL.minZ);
  assert.equal(rail.maxZ, STAIRWELL_RAIL.maxZ);
  assert.equal(rail.minY, LOBBY_FLOOR_Y);
  assert.equal(rail.topY, LOBBY_FLOOR_Y + 0.95);
  // 踊り場→メザニンの通行口（z < LANDING.maxZ）は塞がない
  assert.ok(rail.minZ >= LANDING.maxZ);
});
