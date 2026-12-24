import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPlacement, poseBlocker } from '../src/world/placement.js';

// Casino VIP sofa: seat approach in front, low table blocking it.
// Colliders use the real movement shape { minX, maxX, minZ, maxZ, topY }.
const sofa = {
  targetId: 'vip-sofa-1', kind: 'seat',
  approachPoses: [{ position: [0, 3.9, 0.82] }, { position: [0.8, 3.9, 0.82] }]
};
const tableBlocking = [{ id: 'low-table', minX: -1, maxX: 1, minZ: 0.4, maxZ: 1.2, minY: 3.9, topY: 4.3 }];
const tableMoved = [{ id: 'low-table', minX: -1, maxX: 1, minZ: 1.6, maxZ: 2.4, minY: 3.9, topY: 4.3 }];

test('blocked seat approach is an error, moved table clears it', () => {
  const blocked = checkPlacement([sofa], tableBlocking);
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].kind, 'no-approach');
  assert.match(blocked[0].message, /low-table/);
  assert.deepEqual(checkPlacement([sofa], tableMoved), []);
});

test('spawn overlap, waiver rules and tight clearance', () => {
  const spawn = { targetId: 'entrance', kind: 'spawn', approachPoses: [{ position: [0, 0, 0] }] };
  const wall = [{ id: 'wall', minX: -1, maxX: 1, minZ: -1, maxZ: 1, topY: 3 }];
  assert.equal(checkPlacement([spawn], wall)[0].kind, 'spawn-blocked');
  assert.deepEqual(checkPlacement([{ ...sofa, waiver: { reason: '意図的な狭さ' } }], tableBlocking), []);
  assert.equal(checkPlacement([{ ...sofa, waiver: {} }], tableBlocking)[0].kind, 'waiver-without-reason');
  const oneFree = checkPlacement([sofa],
    [{ id: 'side', minX: 0.5, maxX: 1.2, minZ: 0.4, maxZ: 1.2, minY: 3.9, topY: 4.3 }]);
  assert.equal(oneFree[0].severity, 'warning');
});

test('poseBlocker follows round, overhead and stand-on-top colliders', () => {
  const column = { id: 'column', minX: -1, maxX: 1, minZ: -1, maxZ: 1, round: true, topY: 3 };
  // Corner of the bounding box is outside the cylinder.
  assert.equal(poseBlocker([1.1, 0, 1.1], [column]), null);
  assert.equal(poseBlocker([0.5, 0, 0], [column])?.id, 'column');
  const sign = { id: 'sign', minX: -1, maxX: 1, minZ: -1, maxZ: 1, minY: 2.2, topY: 2.6 };
  assert.equal(poseBlocker([0, 0, 0], [sign]), null);
  const pedestal = { id: 'pedestal', minX: -1, maxX: 1, minZ: -1, maxZ: 1, topY: 0.4 };
  assert.equal(poseBlocker([0, 0.4, 0], [pedestal]), null);
  assert.equal(poseBlocker([0, 0, 0], [pedestal])?.id, 'pedestal');
  // A malformed collider or pose never crashes the check.
  assert.equal(poseBlocker([0, 0, 0], [{ id: 'broken' }, null]), null);
  assert.equal(poseBlocker(null, [column]), null);
});

test('collider height audit counts unspecified heights', async () => {
  const { auditColliderHeights } = await import('../src/world/placement.js');
  const result = auditColliderHeights([
    { id: 'wall', fullHeight: true },
    { id: 'table', topY: 0.8 },
    { id: 'guard' },
    { minX: 0 }
  ]);
  assert.deepEqual(result, { total: 4, unspecified: 2, ids: ['guard', null] });
});


test('placement validation reports malformed contracts without throwing', () => {
  assert.equal(checkPlacement(null, []).at(0).kind, 'invalid-requirements');
  assert.equal(checkPlacement([null], []).at(0).kind, 'invalid-requirement');
  assert.equal(checkPlacement([{ targetId: 'seat-1', kind: 'seat', approachPoses: null }], []).at(0).kind,
    'invalid-approach-poses');
  assert.equal(checkPlacement([{ targetId: 'seat-1', kind: 'seat', waiver: { reason: '   ' } }], []).at(0).kind,
    'waiver-without-reason');
  assert.equal(checkPlacement([{ targetId: 'seat-1', kind: 'seat' }], [], { radius: 0 }).at(0).kind,
    'invalid-options');
  assert.deepEqual(checkPlacement([{ targetId: 'seat-1', kind: 'seat', approachPoses: [] }], null)[0].kind,
    'no-approach');
});
