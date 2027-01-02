import test from 'node:test';
import assert from 'node:assert/strict';
import { createFactoryLayout, canMoveFactoryMachine, canPlaceFactoryMachine, placeFactoryMachine } from '../rooms/fambia-factory/layout.js';

test('placement preview checks fit and occupancy without mutating the layout', () => {
  const layout = createFactoryLayout();
  assert.equal(canPlaceFactoryMachine(layout, 'furnace', { x: 0, z: 0 }, { width: 2, depth: 2 }), true);
  assert.deepEqual(layout, { machines: {}, occupied: {}, conveyors: [] });

  assert.ok(placeFactoryMachine(layout, 'furnace', 'furnace', { x: 0, z: 0 }, { width: 2, depth: 2 }));
  assert.equal(canPlaceFactoryMachine(layout, 'press', { x: 0, z: 0 }), false);
  assert.equal(canPlaceFactoryMachine(layout, 'press', { x: 3, z: 0 }), true);
  // Grid limit is inclusive (±64), so a width-2 footprint centred at x=64
  // occupies x=63..64 and fits; x=65 is the first centre that falls outside.
  assert.equal(canPlaceFactoryMachine(layout, 'press', { x: 64, z: 0 }, { width: 2, depth: 1 }), true);
  assert.equal(canPlaceFactoryMachine(layout, 'press', { x: 65, z: 0 }, { width: 2, depth: 1 }), false);
  assert.equal(canPlaceFactoryMachine(layout, 'furnace', { x: 4, z: 0 }), false);

  assert.equal(Object.keys(layout.machines).length, 1);
  assert.equal(Object.keys(layout.occupied).length, 4);
});

test('machine move preview validates rerouting without mutating the layout', () => {
  const layout = createFactoryLayout();
  assert.ok(placeFactoryMachine(layout, 'furnace', 'furnace', { x: 0, z: 0 }, { width: 2, depth: 2 }));
  assert.ok(placeFactoryMachine(layout, 'press', 'press', { x: 6, z: 0 }, { width: 2, depth: 2 }));
  const before = JSON.parse(JSON.stringify(layout));

  assert.equal(canMoveFactoryMachine(layout, 'furnace', { x: 0, z: 4 }), true);
  assert.equal(canMoveFactoryMachine(layout, 'furnace', { x: 6, z: 0 }), false);
  assert.equal(canMoveFactoryMachine(layout, 'missing', { x: 0, z: 4 }), false);
  assert.deepEqual(layout, before);
});
