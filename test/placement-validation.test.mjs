import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPlacement } from '../src/world/placement.js';

// Casino VIP sofa: seat approach in front, low table blocking it.
const sofa = {
  targetId: 'vip-sofa-1', kind: 'seat',
  approachPoses: [{ position: [0, 3.9, 0.82] }, { position: [0.8, 3.9, 0.82] }]
};
const tableBlocking = [{ id: 'low-table', min: [-1, 3.9, 0.4], max: [1, 4.3, 1.2] }];
const tableMoved = [{ id: 'low-table', min: [-1, 3.9, 1.6], max: [1, 4.3, 2.4] }];

test('blocked seat approach is an error, moved table clears it', () => {
  const blocked = checkPlacement([sofa], tableBlocking);
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].kind, 'no-approach');
  assert.match(blocked[0].message, /low-table/);
  assert.deepEqual(checkPlacement([sofa], tableMoved), []);
});

test('spawn overlap, waiver rules and tight clearance', () => {
  const spawn = { targetId: 'entrance', kind: 'spawn', approachPoses: [{ position: [0, 0, 0] }] };
  const wall = [{ id: 'wall', min: [-1, 0, -1], max: [1, 3, 1] }];
  assert.equal(checkPlacement([spawn], wall)[0].kind, 'spawn-blocked');
  assert.deepEqual(checkPlacement([{ ...sofa, waiver: { reason: '意図的な狭さ' } }], tableBlocking), []);
  assert.equal(checkPlacement([{ ...sofa, waiver: {} }], tableBlocking)[0].kind, 'waiver-without-reason');
  const oneFree = checkPlacement([sofa],
    [{ id: 'side', min: [0.5, 3.9, 0.4], max: [1.2, 4.3, 1.2] }]);
  assert.equal(oneFree[0].severity, 'warning');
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
