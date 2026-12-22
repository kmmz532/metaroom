import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveRoomPortals } from '../src/plugins/portal/room-portals.js';

test('room portals pair up and resolve exits', () => {
  const gates = resolveRoomPortals([
    { id: 'a-to-b', area: 'a', to: 'b', at: [0, 0], rotation: 0 },
    { id: 'b-to-a', area: 'b', to: 'a', at: [10, 5], rotation: Math.PI }
  ]);
  assert.equal(gates[0].pair, 'b-to-a');
  assert.deepEqual(gates[0].areas, ['a', 'b']);
  assert.ok(Math.abs(gates[0].exit.z - 3.8) < 1e-9);
});

test('unpaired portal is an error', () => {
  assert.throws(() => resolveRoomPortals([
    { id: 'a-to-b', area: 'a', to: 'b', at: [0, 0], rotation: 0 }
  ]), /no pair/);
});
