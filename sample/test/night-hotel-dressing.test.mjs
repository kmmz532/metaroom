import assert from 'node:assert/strict';
import test from 'node:test';
import { freeSpots } from '../rooms/night-hotel/dressing.js';

test('wall fittings keep clear of what is already on the wall, of each other and of the corners', () => {
  const taken = [{ z: 2.4, half: 1 }, { z: -1.4, half: .47 }, { z: -2.7, half: .47 }];
  for (const depth of [7.6, 9, 12, 15]) for (const half of [.16, .22, .62]) {
    const spots = freeSpots(depth, taken, half, 3);
    for (const [i, z] of spots.entries()) {
      assert.ok(Math.abs(z) + half <= depth / 2);
      assert.ok(taken.every(t => Math.abs(z - t.z) >= t.half + half - 1e-9));
      assert.ok(spots.every((s, j) => i === j || Math.abs(z - s) >= half * 2 + .6 - 1e-9));
    }
  }
});

test('a wall that is full takes no fittings', () => {
  assert.deepEqual(freeSpots(8, [{ z: 0, half: 4 }], .16, 2), []);
});
