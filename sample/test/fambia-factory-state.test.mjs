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
  tickFactoryMachines,
  transferMachineOutput,
  addMachineInput,
  startMachineRecipe,
  collectMachineOutputs,
  getMachineRecipeStatus,
  loadMachineInputFromInventory
} from '../rooms/fambia-factory/state.js';
import {
  createFactoryLayout,
  placeFactoryMachine,
  removeFactoryMachine,
  moveFactoryMachine,
  findConveyorPath,
  connectFactoryConveyor,
  getFactoryMachineAt
} from '../rooms/fambia-factory/layout.js';

test('factory machine footprints are bounded by the playable grid', () => {
  const layout = createFactoryLayout();
  assert.equal(placeFactoryMachine(layout, 'oversized', 'storage', { x: 0, z: 0 },
    { width: Number.MAX_SAFE_INTEGER, depth: 1 }), false);
  assert.equal(placeFactoryMachine(layout, 'too-wide', 'storage', { x: 0, z: 0 },
    { width: 130, depth: 1 }), false);
  assert.equal(Object.keys(layout.machines).length, 0);
  assert.equal(Object.keys(layout.occupied).length, 0);

  const edgeToEdge = placeFactoryMachine(layout, 'full-row', 'storage', { x: 0, z: 0 },
    { width: 129, depth: 1 });
  assert.ok(edgeToEdge);
  assert.equal(edgeToEdge.cells.length, 129);
  assert.equal(layout.occupied['-64,0'], 'full-row');
  assert.equal(layout.occupied['64,0'], 'full-row');
});

test('ore can be mined and loaded onto a conveyor up to its capacity', () => {
  const state = createFactoryState();
  mineOre(state);
  assert.equal(loadOreOntoConveyor(state, 0), true);
  assert.equal(state.inventory['raw-ore'], 0);
  assert.equal(loadOreOntoConveyor(state, CONVEYOR_CAPACITY), false);
});

test('conveyor loading rejects invalid queue counts without consuming ore', () => {
  const state = createFactoryState();
  mineOre(state);
  assert.equal(loadOreOntoConveyor(state, -1), false);
  assert.equal(loadOreOntoConveyor(state, 1.5), false);
  assert.equal(loadOreOntoConveyor(state, NaN), false);
  assert.equal(state.inventory['raw-ore'], 1);
  assert.equal(loadOreOntoConveyor(state, 0), true);
  assert.equal(state.inventory['raw-ore'], 0);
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

test('a machine consumes multiple inputs and produces multiple outputs', () => {
  const state = createFactoryState({
    items: [{ id: 'copper' }, { id: 'polymer' }, { id: 'wire' }, { id: 'gear' }],
    recipes: [{
      id: 'assemble-kit',
      inputs: [{ item: 'copper', amount: 2 }, { item: 'polymer', amount: 3 }],
      outputs: [{ item: 'wire', amount: 4 }, { item: 'gear', amount: 1 }],
      duration: 4
    }],
    machines: [{ id: 'assembler', accepts: ['assemble-kit'] }]
  });
  assert.equal(addMachineInput(state, 'assembler', 'copper', 2), true);
  assert.equal(addMachineInput(state, 'assembler', 'polymer', 2), true);
  assert.equal(startMachineRecipe(state, 'assembler', 'assemble-kit'), false);
  assert.equal(addMachineInput(state, 'assembler', 'polymer', 1), true);
  assert.equal(startMachineRecipe(state, 'assembler', 'assemble-kit'), true);
  assert.equal(state.machines.assembler.inputs.copper, 0);
  assert.equal(state.machines.assembler.inputs.polymer, 0);
  assert.deepEqual(tickFactoryMachines(state, 4), { ingotReady: false, plateReady: false });
  assert.equal(collectMachineOutputs(state, 'assembler'), true);
  assert.equal(state.inventory.wire, 4);
  assert.equal(state.inventory.gear, 1);
});

test('factory machines occupy grid cells and conveyors route around them', () => {
  const layout = createFactoryLayout();
  assert.ok(placeFactoryMachine(layout, 'furnace', 'furnace', { x: 0, z: 0 }, { width: 2, depth: 2 }));
  assert.equal(placeFactoryMachine(layout, 'overlap', 'press', { x: 0, z: 0 }), false);
  assert.ok(placeFactoryMachine(layout, 'press', 'press', { x: 4, z: 0 }));
  assert.ok(placeFactoryMachine(layout, 'blocker', 'storage', { x: 2, z: 0 }));
  const path = findConveyorPath(layout, { x: 1, z: 0 }, { x: 3, z: 0 });
  assert.ok(path);
  assert.ok(path.length > 3);
  assert.ok(path.every(cell => !layout.occupied[`${cell.x},${cell.z}`]));
  const route = connectFactoryConveyor(layout, 'furnace-to-press',
    { machine: 'furnace', port: { x: 1, z: 0 } },
    { machine: 'press', port: { x: 3, z: 0 } });
  assert.ok(route);
  assert.equal(route.path.length, path.length);
  assert.equal(removeFactoryMachine(layout, 'furnace'), true);
  assert.equal(layout.conveyors.length, 0);
});



test('new conveyor routes avoid crossing existing conveyor segments', () => {
  const layout = createFactoryLayout();
  placeFactoryMachine(layout, 'source-a', 'loader', { x: 0, z: 0 });
  placeFactoryMachine(layout, 'target-a', 'furnace', { x: 4, z: 0 });
  placeFactoryMachine(layout, 'source-b', 'loader', { x: 0, z: 4 });
  placeFactoryMachine(layout, 'target-b', 'furnace', { x: 4, z: 4 });

  const first = connectFactoryConveyor(layout, 'route-a',
    { machine: 'source-a', port: { x: 1, z: 0 } },
    { machine: 'target-a', port: { x: 3, z: 0 } });
  assert.ok(first);

  const second = connectFactoryConveyor(layout, 'route-b',
    { machine: 'source-b', port: { x: 1, z: 4 } },
    { machine: 'target-b', port: { x: 3, z: 4 } });
  assert.ok(second);
  const firstCells = new Set(first.path.map(cell => `${cell.x},${cell.z}`));
  assert.ok(second.path.every(cell => !firstCells.has(`${cell.x},${cell.z}`)));
});

test('conveyor ports must touch the footprint of their connected machines', () => {
  const layout = createFactoryLayout();
  placeFactoryMachine(layout, 'furnace', 'furnace', { x: 0, z: 0 }, { width: 2, depth: 2 });
  placeFactoryMachine(layout, 'press', 'press', { x: 5, z: 0 });

  assert.equal(connectFactoryConveyor(layout, 'remote-source',
    { machine: 'furnace', port: { x: 3, z: 0 } },
    { machine: 'press', port: { x: 4, z: 0 } }), false);
  assert.equal(connectFactoryConveyor(layout, 'remote-destination',
    { machine: 'furnace', port: { x: 1, z: 0 } },
    { machine: 'press', port: { x: 2, z: 0 } }), false);
  assert.equal(layout.conveyors.length, 0);

  assert.ok(connectFactoryConveyor(layout, 'valid-route',
    { machine: 'furnace', port: { x: 1, z: 0 } },
    { machine: 'press', port: { x: 4, z: 0 } }));
});

test('legacy counters reflect the same buffer and collected outputs as the generic recipe', () => {
  const state = createFactoryState();
  state.furnace.buffer = 2;
  assert.equal(state.furnace.inputs['raw-ore'], 2);
  assert.equal(startSmelting(state), true);
  assert.equal(state.furnace.buffer, 0);
  tickFactoryMachines(state, 3);
  assert.equal(state.furnace.output, 1);
  assert.equal(collectIngot(state), true);
  assert.equal(state.furnace.output, 0);
  assert.equal(startPressing(state), true);
  assert.equal(state.inventory['metal-ingot'], 0);
  assert.equal(startPressing(state), false);
});

test('machines must collect completed outputs before starting another recipe', () => {
  const state = createFactoryState();
  deliverOreToFurnace(state);
  deliverOreToFurnace(state);
  assert.equal(startSmelting(state), true);
  tickFactoryMachines(state, 3);
  assert.equal(state.furnace.output, 1);

  assert.equal(startSmelting(state), false);
  assert.equal(state.furnace.output, 1);
  assert.equal(state.furnace.remaining, 0);

  assert.equal(collectIngot(state), true);
  deliverOreToFurnace(state);
  deliverOreToFurnace(state);
  assert.equal(startSmelting(state), true);
});

test('a failed recipe never consumes partial or repeated ingredients', () => {
  const state = createFactoryState({
    items: [{ id: 'ingot' }, { id: 'plate' }],
    recipes: [{ id: 'press-plate', inputs: [{ item: 'ingot', amount: 2 }, { item: 'ingot', amount: 2 }],
      outputs: [{ item: 'plate', amount: 1 }], duration: 2 }],
    machines: [{ id: 'press', accepts: ['press-plate'] }]
  });
  addMachineInput(state, 'press', 'ingot', 2);
  state.inventory.ingot = 1;
  assert.equal(startPressing(state), false);
  assert.equal(state.press.buffer, 2);
  assert.equal(state.inventory.ingot, 1);
  state.inventory.ingot++;
  assert.equal(startPressing(state), true);
  assert.equal(state.press.buffer, 0);
  assert.equal(state.inventory.ingot, 0);
});

test('recipe status explains every missing ingredient without consuming anything', () => {
  const state = createFactoryState({
    items: [{ id: 'copper' }, { id: 'polymer' }, { id: 'wire' }],
    recipes: [{ id: 'assemble-wire', inputs: [{ item: 'copper', amount: 2 }, { item: 'polymer', amount: 3 }],
      outputs: [{ item: 'wire', amount: 1 }], duration: 4 }],
    machines: [{ id: 'assembler', accepts: ['assemble-wire'] }]
  });
  assert.deepEqual(getMachineRecipeStatus(state, 'assembler', 'assemble-wire'), {
    machineId: 'assembler', recipeId: 'assemble-wire', running: false, hasOutput: false,
    missingInputs: [{ item: 'copper', amount: 2 }, { item: 'polymer', amount: 3 }], canStart: false
  });
  addMachineInput(state, 'assembler', 'copper', 1);
  state.inventory.polymer = 2;
  const status = getMachineRecipeStatus(state, 'assembler', 'assemble-wire', { fromInventory: true });
  assert.deepEqual(status.missingInputs, [{ item: 'copper', amount: 1 }, { item: 'polymer', amount: 1 }]);
  assert.equal(state.machines.assembler.inputs.copper, 1);
  assert.equal(state.inventory.polymer, 2);
  addMachineInput(state, 'assembler', 'copper', 1);
  state.inventory.polymer = 3;
  assert.equal(getMachineRecipeStatus(state, 'assembler', 'assemble-wire', { fromInventory: true }).canStart, true);
  assert.equal(startMachineRecipe(state, 'assembler', 'assemble-wire', { fromInventory: true }), true);
  assert.equal(getMachineRecipeStatus(state, 'assembler', 'assemble-wire').running, true);
});


test('recipes reject unsafe ingredient and output amounts', () => {
  const definitions = {
    items: [{ id: 'ore' }, { id: 'ingot' }],
    recipes: [{ id: 'unsafe', inputs: [{ item: 'ore', amount: Number.MAX_SAFE_INTEGER + 1 }],
      outputs: [{ item: 'ingot', amount: 1 }], duration: 1 }],
    machines: [{ id: 'furnace', accepts: ['unsafe'] }]
  };
  const state = createFactoryState(definitions);
  assert.equal(getMachineRecipeStatus(state, 'furnace', 'unsafe'), null);
  assert.equal(startMachineRecipe(state, 'furnace', 'unsafe'), false);

  definitions.recipes[0].inputs[0].amount = 1;
  definitions.recipes[0].outputs[0].amount = Number.MAX_SAFE_INTEGER + 1;
  const outputState = createFactoryState(definitions);
  assert.equal(getMachineRecipeStatus(outputState, 'furnace', 'unsafe'), null);
  assert.equal(startMachineRecipe(outputState, 'furnace', 'unsafe'), false);
});

test('duplicate recipe outputs are aggregated before accepting unsafe totals', () => {
  const definitions = {
    items: [{ id: 'ore' }, { id: 'ingot' }],
    recipes: [{ id: 'duplicate-output', inputs: [{ item: 'ore', amount: 1 }],
      outputs: [{ item: 'ingot', amount: Number.MAX_SAFE_INTEGER }, { item: 'ingot', amount: 1 }],
      duration: 1 }],
    machines: [{ id: 'furnace', accepts: ['duplicate-output'] }]
  };
  const state = createFactoryState(definitions);
  assert.equal(getMachineRecipeStatus(state, 'furnace', 'duplicate-output'), null);
  assert.equal(startMachineRecipe(state, 'furnace', 'duplicate-output'), false);
  assert.equal(state.machines.furnace.inputs.ore ?? 0, 0);
});

test('collecting outputs is atomic when inventory would exceed safe integer range', () => {
  const state = createFactoryState({
    items: [{ id: 'ingot' }, { id: 'plate' }],
    recipes: [{ id: 'make-parts', inputs: [{ item: 'ingot', amount: 1 }],
      outputs: [{ item: 'plate', amount: 2 }], duration: 1 }],
    machines: [{ id: 'assembler', accepts: ['make-parts'] }]
  });
  state.machines.assembler.outputs.plate = 2;
  state.inventory.plate = Number.MAX_SAFE_INTEGER - 1;
  assert.equal(collectMachineOutputs(state, 'assembler'), false);
  assert.equal(state.inventory.plate, Number.MAX_SAFE_INTEGER - 1);
  assert.equal(state.machines.assembler.outputs.plate, 2);
});

test('completed recipes wait when their output buffer would overflow', () => {
  const state = createFactoryState({
    items: [{ id: 'ore' }, { id: 'plate' }],
    recipes: [{ id: 'make-plate', inputs: [{ item: 'ore', amount: 1 }],
      outputs: [{ item: 'plate', amount: 2 }], duration: 1 }],
    machines: [{ id: 'assembler', accepts: ['make-plate'] }]
  });
  state.machines.assembler.inputs.ore = 1;
  state.machines.assembler.outputs.plate = Number.MAX_SAFE_INTEGER;
  assert.equal(startMachineRecipe(state, 'assembler', 'make-plate'), false);

  state.machines.assembler.outputs.plate = 0;
  assert.equal(startMachineRecipe(state, 'assembler', 'make-plate'), true);
  state.machines.assembler.outputs.plate = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(tickFactoryMachines(state, 1), { ingotReady: false, plateReady: false });
  assert.equal(state.machines.assembler.outputs.plate, Number.MAX_SAFE_INTEGER);
  assert.ok(state.machines.assembler.remaining > 0);

  assert.equal(collectMachineOutputs(state, 'assembler'), true);
  assert.equal(state.inventory.plate, Number.MAX_SAFE_INTEGER);
  assert.deepEqual(tickFactoryMachines(state, 1), { ingotReady: false, plateReady: true });
  assert.equal(state.machines.assembler.outputs.plate, 2);
});

test('grid cell lookup resolves every occupied cell to its machine', () => {
  const layout = createFactoryLayout();
  const machine = placeFactoryMachine(layout, 'assembler', 'assembler', { x: 3, z: 2 }, { width: 2, depth: 2 });
  assert.ok(machine);
  assert.deepEqual(getFactoryMachineAt(layout, { x: 2, z: 1 }), {
    machine, cell: { x: 2, z: 1 }
  });
  assert.equal(getFactoryMachineAt(layout, { x: 0, z: 0 }), null);
  assert.equal(getFactoryMachineAt(layout, { x: 65, z: 0 }), null);
  assert.equal(getFactoryMachineAt(null, { x: 0, z: 0 }), null);
});


test('machine input buffers reject unsafe integers and overflow without mutation', () => {
  const state = createFactoryState();
  assert.equal(addMachineInput(state, 'furnace', 'raw-ore', Number.MAX_SAFE_INTEGER + 1), false);
  assert.equal(addMachineInput(state, 'furnace', 'raw-ore', Number.MAX_SAFE_INTEGER), true);
  assert.equal(addMachineInput(state, 'furnace', 'raw-ore', 1), false);
  assert.equal(state.furnace.inputs['raw-ore'], Number.MAX_SAFE_INTEGER);
});

test('inventory ingredients can be loaded into a machine before production starts', () => {
  const state = createFactoryState();
  state.inventory['metal-ingot'] = 2;
  assert.equal(loadMachineInputFromInventory(state, 'press', 'metal-ingot', 1), true);
  assert.equal(state.inventory['metal-ingot'], 1);
  assert.equal(state.press.inputs['metal-ingot'], 1);
  assert.equal(getMachineRecipeStatus(state, 'press', 'press-plate').canStart, true);
  assert.equal(startPressing(state), true);
  assert.equal(state.press.inputs['metal-ingot'], 0);
  assert.equal(state.inventory['metal-ingot'], 1);
});

test('loading machine inputs rejects unavailable or unsupported items without consuming inventory', () => {
  const state = createFactoryState();
  state.inventory['metal-ingot'] = 1;
  assert.equal(loadMachineInputFromInventory(state, 'press', 'metal-ingot', 2), false);
  assert.equal(loadMachineInputFromInventory(state, 'furnace', 'metal-ingot', 1), false);
  assert.equal(loadMachineInputFromInventory(state, 'press', 'metal-ingot', 0), false);
  assert.equal(state.inventory['metal-ingot'], 1);
});


test('mining rejects unsafe inventory values without changing them', () => {
  const state = createFactoryState();
  state.inventory['raw-ore'] = Number.MAX_SAFE_INTEGER;
  assert.equal(mineOre(state), false);
  assert.equal(state.inventory['raw-ore'], Number.MAX_SAFE_INTEGER);
  state.inventory['raw-ore'] = Number.MAX_SAFE_INTEGER - 1;
  assert.equal(mineOre(state), true);
  assert.equal(state.inventory['raw-ore'], Number.MAX_SAFE_INTEGER);
});

test('conveyor loading rejects corrupted inventory counts without consuming them', () => {
  const state = createFactoryState();
  state.inventory['raw-ore'] = Number.MAX_SAFE_INTEGER + 1;
  assert.equal(loadOreOntoConveyor(state, 0), false);
  assert.equal(state.inventory['raw-ore'], Number.MAX_SAFE_INTEGER + 1);
});


test('completed machine outputs can feed a compatible downstream machine directly', () => {
  const state = createFactoryState();
  state.furnace.outputs['metal-ingot'] = 1;

  assert.equal(transferMachineOutput(state, 'furnace', 'press', 'metal-ingot'), true);
  assert.equal(state.furnace.outputs['metal-ingot'], 0);
  assert.equal(state.press.inputs['metal-ingot'], 1);
  assert.equal(state.inventory['metal-ingot'], 0);
  assert.equal(getMachineRecipeStatus(state, 'press', 'press-plate').canStart, true);
  assert.equal(startPressing(state), true);
});

test('machine output transfer rejects incompatible or overflowing transfers atomically', () => {
  const state = createFactoryState();
  state.furnace.outputs['raw-ore'] = 1;
  state.press.inputs['metal-ingot'] = Number.MAX_SAFE_INTEGER;

  assert.equal(transferMachineOutput(state, 'furnace', 'press', 'raw-ore'), false);
  state.furnace.outputs['metal-ingot'] = 1;
  assert.equal(transferMachineOutput(state, 'furnace', 'press', 'metal-ingot'), false);
  assert.equal(state.furnace.outputs['metal-ingot'], 1);
  assert.equal(state.press.inputs['metal-ingot'], Number.MAX_SAFE_INTEGER);
  assert.equal(transferMachineOutput(state, 'press', 'press', 'metal-ingot'), false);
  assert.equal(transferMachineOutput(state, 'missing', 'press', 'metal-ingot'), false);
});

test('moving a machine updates its footprint and reroutes attached conveyors atomically', () => {
  const layout = createFactoryLayout();
  placeFactoryMachine(layout, 'loader', 'loader', { x: 0, z: 0 });
  placeFactoryMachine(layout, 'furnace', 'furnace', { x: 6, z: 0 });
  const route = connectFactoryConveyor(layout, 'ore-line',
    { machine: 'loader', port: { x: 1, z: 0 } },
    { machine: 'furnace', port: { x: 5, z: 0 } });
  assert.ok(route);

  assert.equal(moveFactoryMachine(layout, 'loader', { x: 0, z: 2 }), true);
  assert.deepEqual(layout.machines.loader.cell, { x: 0, z: 2 });
  assert.equal(layout.occupied['0,0'], undefined);
  assert.equal(layout.occupied['0,2'], 'loader');
  assert.deepEqual(layout.conveyors[0].from.port, { x: 1, z: 2 });
  assert.deepEqual(layout.conveyors[0].path[0], { x: 1, z: 2 });
  assert.deepEqual(layout.conveyors[0].path.at(-1), { x: 5, z: 0 });
});

test('blocked machine movement leaves its footprint and conveyor routes unchanged', () => {
  const layout = createFactoryLayout();
  placeFactoryMachine(layout, 'loader', 'loader', { x: 0, z: 0 });
  placeFactoryMachine(layout, 'furnace', 'furnace', { x: 6, z: 0 });
  assert.ok(connectFactoryConveyor(layout, 'ore-line',
    { machine: 'loader', port: { x: 1, z: 0 } },
    { machine: 'furnace', port: { x: 5, z: 0 } }));
  const before = JSON.stringify({ machine: layout.machines.loader, occupied: layout.occupied, conveyors: layout.conveyors });

  assert.equal(moveFactoryMachine(layout, 'loader', { x: 6, z: 0 }), false);
  assert.equal(JSON.stringify({ machine: layout.machines.loader, occupied: layout.occupied, conveyors: layout.conveyors }), before);
});


test('recipe status and start reject unsafe combined buffered and inventory amounts atomically', () => {
  const state = createFactoryState({
    items: [{ id: 'ore' }, { id: 'plate' }],
    recipes: [{ id: 'make-plate', inputs: [{ item: 'ore', amount: Number.MAX_SAFE_INTEGER }],
      outputs: [{ item: 'plate', amount: 1 }], duration: 1 }],
    machines: [{ id: 'assembler', accepts: ['make-plate'] }]
  });
  state.machines.assembler.inputs.ore = 1;
  state.inventory.ore = Number.MAX_SAFE_INTEGER;
  assert.equal(getMachineRecipeStatus(state, 'assembler', 'make-plate', { fromInventory: true }), null);
  assert.equal(startMachineRecipe(state, 'assembler', 'make-plate', { fromInventory: true }), false);
  assert.equal(state.machines.assembler.inputs.ore, 1);
  assert.equal(state.inventory.ore, Number.MAX_SAFE_INTEGER);
  assert.equal(state.machines.assembler.remaining, 0);
});
