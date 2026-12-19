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
