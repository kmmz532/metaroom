import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONVEYOR_CAPACITY,
  collectIngot,
  collectPlate,
  createFactoryState,
  deliverOreToFurnace,
  loadOreOntoConveyor,
  mineOre,
  startPressing,
  startSmelting,
  tickFactoryMachines
} from '../rooms/fambia-factory/state.js';

test('ore can be mined and loaded onto a conveyor up to its capacity', () => {
  const state = createFactoryState();
  mineOre(state);
  assert.equal(loadOreOntoConveyor(state, 0), true);
  assert.equal(state.inventory['raw-ore'], 0);
  assert.equal(loadOreOntoConveyor(state, CONVEYOR_CAPACITY), false);
});

test('delivered ore is buffered and smelting consumes exactly two units', () => {
  const state = createFactoryState();
  deliverOreToFurnace(state);
  assert.equal(startSmelting(state), false);
  deliverOreToFurnace(state);
  assert.equal(startSmelting(state), true);
  assert.equal(state.furnace.buffer, 0);
  assert.equal(state.furnace.remaining, 3);
  assert.equal(startSmelting(state), false);
});

test('completed smelting and pressing produce collectable inventory', () => {
  const state = createFactoryState();
  deliverOreToFurnace(state);
  deliverOreToFurnace(state);
  assert.equal(startSmelting(state), true);
  assert.deepEqual(tickFactoryMachines(state, 3), { ingotReady: true, plateReady: false });
  assert.equal(collectIngot(state), true);
  assert.equal(state.inventory['metal-ingot'], 1);
  assert.equal(startPressing(state), true);
  assert.equal(startPressing(state), false);
  assert.deepEqual(tickFactoryMachines(state, 2), { ingotReady: false, plateReady: true });
  assert.equal(collectPlate(state), true);
  assert.equal(state.inventory['metal-plate'], 1);
});

test('registered recipe amounts and durations drive the production loop', () => {
  const state = createFactoryState({
    items: [{ id: 'ore' }, { id: 'ingot' }, { id: 'plate' }],
    recipes: [
      { id: 'smelt-ore', inputs: [{ item: 'ore', amount: 3 }], outputs: [{ item: 'ingot', amount: 2 }], duration: 7, machine: 'furnace' },
      { id: 'press-plate', inputs: [{ item: 'ingot', amount: 2 }], outputs: [{ item: 'plate', amount: 4 }], duration: 5, machine: 'press' }
    ],
    machines: [
      { id: 'furnace', accepts: ['smelt-ore'] },
      { id: 'press', accepts: ['press-plate'] }
    ]
  });
  state.furnace.buffer = 3;
  assert.equal(startSmelting(state), true);
  assert.equal(state.furnace.remaining, 7);
  assert.deepEqual(tickFactoryMachines(state, 7), { ingotReady: true, plateReady: false });
  assert.equal(collectIngot(state), true);
  assert.equal(state.inventory.ingot, 2);
  assert.equal(startPressing(state), true);
  assert.equal(state.inventory.ingot, 0);
  assert.equal(state.press.remaining, 5);
  assert.deepEqual(tickFactoryMachines(state, 5), { ingotReady: false, plateReady: true });
  assert.equal(collectPlate(state), true);
  assert.equal(state.inventory.plate, 4);
});
