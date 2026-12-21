import assert from 'node:assert/strict';
import test from 'node:test';
import { createSampleNavigation } from '../navigation.js';

test('sample navigation travels, refuses duplicates and unknown areas', async () => {
  const applied = [];
  let unavailable = 0;
  const navigation = createSampleNavigation({
    places: { room: { point: { x: 0, z: 0 }, yaw: 0 }, garden: { point: { x: 10, z: 5, yaw: 1 } } },
    currentArea: 'room',
    canTravel: () => true,
    isUsing: () => false,
    apply: resolved => applied.push(resolved),
    onUnavailable: () => { unavailable++; }
  });
  assert.equal((await navigation.travelTo('garden')).ok, true);
  assert.deepEqual(applied[0].arrival, { position: [10, 0, 5], yaw: 1 });
  assert.equal((await navigation.travelTo('nowhere')).ok, false);
  assert.equal(unavailable, 1);
  assert.equal(navigation.current().areaId, 'garden');
});
