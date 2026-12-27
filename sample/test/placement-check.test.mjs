import assert from 'node:assert/strict';
import test from 'node:test';
import { checkSamplePlacements, seatRequirement, warnSamplePlacements } from '../placement-check.js';

const wall = [{ id: 'wall', minX: -1, maxX: 1, minZ: 0.2, maxZ: 1.2, topY: 3 }];
const room = (colliders, extra = {}) => ({ bounds: { minX: -4, maxX: 4, minZ: -4, maxZ: 4 }, colliders: () => colliders, ...extra });
const seat = { x: 0, wz: 0, seatY: 0.45, faceYaw: 0 };

test('blocked seat and spawn warn with the room name, free ones do not', () => {
  const result = checkSamplePlacements({
    rooms: [['lobby', room(wall)], ['garden', room([])]],
    seatsByRoom: { lobby: [seat], garden: [seat] },
    spawnsByRoom: { lobby: [{ id: 'spawn', x: 0, z: 0.7 }], garden: [{ x: 0, z: 0 }] }
  });
  assert.deepEqual(result.checked, ['lobby', 'garden']);
  assert.deepEqual(result.warnings.map((w) => [w.room, w.kind]),
    [['lobby', 'spawn-blocked'], ['lobby', 'no-approach']]);
});

test('waivers and opt-outs are respected for rooms, seats and actions', () => {
  const result = checkSamplePlacements({
    rooms: [
      ['intentional', room(wall, { placement: { waiver: { reason: '意図的に狭い' } } })],
      ['off', room(wall, { placement: false })],
      ['mixed', room(wall)]
    ],
    seatsByRoom: {
      intentional: [seat],
      off: [seat],
      mixed: [{ ...seat, waiver: { reason: '壁際のベンチ' } }, { ...seat, placement: false }]
    },
    interactables: [
      ['waived-action', { action: () => ({ target: { x: 0, z: 0 }, approachTarget: { x: 0, z: 0.7 }, waiver: { reason: '演出' } }) }],
      ['non-physical', { action: () => ({ target: { x: 0, z: 0 }, approachTarget: { x: 0, z: 0.7 }, occlusion: false }) }],
      ['no-approach-declared', { action: () => ({ target: { x: 0, z: 0.7 } }) }]
    ]
  });
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.skipped.map((s) => s.room), ['intentional', 'off']);
  assert.deepEqual(result.checked, ['mixed']);
});

test('declared approachTarget inside a room is checked; broken entries never throw', () => {
  const result = checkSamplePlacements({
    rooms: [['lobby', room(wall)], ['dynamic', { colliders: () => { throw new Error('not built yet'); } }]],
    interactables: [
      ['door', { action: () => ({ target: { x: 0, z: 1 }, approachTarget: { x: 0, z: 0.7 } }) }],
      ['broken', { action: () => { throw new Error('boom'); } }],
      ['outside', { action: () => ({ target: { x: 99, z: 99 }, approachTarget: { x: 99, z: 99 } }) }]
    ]
  });
  assert.deepEqual(result.warnings.map((w) => [w.room, w.targetId, w.kind]),
    [['lobby', 'action:door', 'no-approach']]);
  assert.deepEqual(result.skipped, [{ room: 'dynamic', reason: 'colliders unavailable at startup' }]);
});

test('waiver without a reason warns instead of silently skipping', () => {
  const result = checkSamplePlacements({
    rooms: [['lobby', room([], { placementWaiver: {} })]],
    seatsByRoom: { lobby: [{ ...seat, waiver: {} }] }
  });
  assert.deepEqual(result.warnings.map((w) => w.kind),
    ['waiver-without-reason', 'waiver-without-reason']);
});

test('seat approach poses stand in front of the seat at floor height', () => {
  const requirement = seatRequirement({ x: 1, wz: 2, seatY: 3.25, faceYaw: Math.PI / 2 }, 0);
  assert.equal(requirement.approachPoses[0].position[1], 2.8);
  assert.ok(requirement.approachPoses[0].position[0] > 1);
  assert.equal(requirement.approachPoses[0].position[2], 2);
});

test('warnSamplePlacements only warns', () => {
  const lines = [];
  const result = checkSamplePlacements({
    rooms: [['lobby', room(wall)]],
    seatsByRoom: { lobby: [seat] }
  });
  warnSamplePlacements(result, (line) => lines.push(line));
  assert.match(lines[0], /^\[placement\] lobby /);
  assert.match(lines.at(-1), /1 warning\(s\) in lobby/);
});
