import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFactoryLayout,
  placeFactoryMachine,
  connectFactoryConveyor
} from '../rooms/fambia-factory/layout.js';

test('conveyor routes cannot reuse an existing route endpoint', () => {
  const layout = createFactoryLayout();
  placeFactoryMachine(layout, 'source-a', 'loader', { x: 0, z: 0 });
  placeFactoryMachine(layout, 'target-a', 'furnace', { x: 4, z: 0 });
  placeFactoryMachine(layout, 'source-b', 'loader', { x: 2, z: -1 });
  placeFactoryMachine(layout, 'target-b', 'furnace', { x: 2, z: 2 });

  assert.ok(connectFactoryConveyor(layout, 'route-a',
    { machine: 'source-a', port: { x: 1, z: 0 } },
    { machine: 'target-a', port: { x: 3, z: 0 } }));

  assert.equal(connectFactoryConveyor(layout, 'route-b',
    { machine: 'source-b', port: { x: 2, z: 0 } },
    { machine: 'target-b', port: { x: 2, z: 1 } }), false);
  assert.equal(layout.conveyors.length, 1);
});
