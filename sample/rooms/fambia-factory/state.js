// Pure Fambia Factory simulation state. Keep Three.js and MetaRoom APIs out of this module.
export const CONVEYOR_CAPACITY = 4;
const DEFAULT_DEFINITIONS = {
  items: [{ id: 'raw-ore' }, { id: 'metal-ingot' }, { id: 'metal-plate' }],
  recipes: [
    { id: 'smelt-ore', inputs: [{ item: 'raw-ore', amount: 2 }], outputs: [{ item: 'metal-ingot', amount: 1 }], duration: 3, machine: 'furnace' },
    { id: 'press-plate', inputs: [{ item: 'metal-ingot', amount: 1 }], outputs: [{ item: 'metal-plate', amount: 1 }], duration: 2, machine: 'press' }
  ],
  machines: [{ id: 'furnace', accepts: ['smelt-ore'] }, { id: 'press', accepts: ['press-plate'] }]
};
const byId = definitions => Object.fromEntries(definitions.map(definition => [definition.id, definition]));
function makeMachineState(definition, recipes) {
  const machine = { ...definition, remaining: 0, currentRecipe: null, inputs: {}, outputs: {} };
  // Legacy counters are views of the actual recipe buffers, including direct writes.
  const primary = () => recipes[machine.currentRecipe ?? definition.accepts?.[0]];
  const counter = (side, values) => ({
    enumerable: true,
    get() {
      const item = primary()?.[side]?.[0]?.item;
      return item ? values[item] ?? 0 : 0;
    },
    set(amount) {
      const item = primary()?.[side]?.[0]?.item;
      if (item && Number.isSafeInteger(amount) && amount >= 0) values[item] = amount;
    }
  });
  Object.defineProperties(machine, { buffer: counter('inputs', machine.inputs), output: counter('outputs', machine.outputs) });
  return machine;
}

export function createFactoryState(definitions = DEFAULT_DEFINITIONS) {
  const items = definitions.items?.length ? definitions.items : DEFAULT_DEFINITIONS.items;
  const recipes = definitions.recipes?.length ? definitions.recipes : DEFAULT_DEFINITIONS.recipes;
  const machines = definitions.machines?.length ? definitions.machines : DEFAULT_DEFINITIONS.machines;
  const recipeMap = byId(recipes);
  const state = {
    inventory: Object.fromEntries(items.map(item => [item.id, 0])),
    recipes: recipeMap,
    machines: Object.fromEntries(machines.map(machine => [machine.id, makeMachineState(machine, recipeMap)]))
  };
  state.furnace = state.machines.furnace ?? null;
  state.press = state.machines.press ?? null;
  return state;
}

function recipeFor(state, id) { return state.recipes[id]; }
function hasSafeRecipeOutputs(state, recipe) {
  const totals = new Map();
  for (const output of recipe.outputs ?? []) {
    if (!Number.isSafeInteger(output.amount) || output.amount <= 0 || !(output.item in state.inventory)) return false;
    const total = (totals.get(output.item) ?? 0) + output.amount;
    if (!Number.isSafeInteger(total)) return false;
    totals.set(output.item, total);
  }
  return totals.size > 0;
}
function machineAccepts(machine, recipeId) { return Boolean(machine && (machine.accepts ?? []).includes(recipeId)); }
export function getMachineRecipeStatus(state, machineId, recipeId, { fromInventory = false } = {}) {
  const machine = state.machines[machineId], recipe = recipeFor(state, recipeId);
  if (!machine || !recipe || !machineAccepts(machine, recipeId) ||
      !Number.isFinite(recipe.duration) || recipe.duration <= 0 ||
      !recipe.inputs?.length || !recipe.outputs?.length) return null;
  const required = new Map();
  for (const input of recipe.inputs) {
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || !(input.item in state.inventory)) return null;
    const total = (required.get(input.item) ?? 0) + input.amount;
    if (!Number.isSafeInteger(total)) return null;
    required.set(input.item, total);
  }
  if (!hasSafeRecipeOutputs(state, recipe)) return null;
  const missingInputs = [];
  for (const [item, amount] of required) {
    const buffered = machine.inputs[item] ?? 0;
    const inventory = fromInventory ? state.inventory[item] ?? 0 : 0;
    if (!Number.isSafeInteger(buffered) || buffered < 0 ||
        !Number.isSafeInteger(inventory) || inventory < 0) return null;
    const available = buffered + inventory;
    if (!Number.isSafeInteger(available)) return null;
    if (available < amount) missingInputs.push({ item, amount: amount - available });
  }
  const hasOutput = Object.values(machine.outputs).some(amount => amount > 0);
  const running = machine.remaining > 0;
  return {
    machineId, recipeId, running, hasOutput, missingInputs,
    canStart: !running && !hasOutput && missingInputs.length === 0
  };
}
export function addMachineInput(state, machineId, item, amount = 1) {
  const machine = state.machines[machineId];
  if (!machine || !Number.isSafeInteger(amount) || amount <= 0) return false;
  const recipe = Object.values(state.recipes).find(candidate =>
    machineAccepts(machine, candidate.id) && candidate.inputs?.some(input => input.item === item));
  if (!recipe) return false;
  const nextAmount = (machine.inputs[item] ?? 0) + amount;
  if (!Number.isSafeInteger(nextAmount)) return false;
  machine.inputs[item] = nextAmount;
  return true;
}

// Move completed items directly between compatible machine buffers.
// This is the simulation primitive for automated machine-to-machine logistics.
export function transferMachineOutput(state, sourceMachineId, destinationMachineId, item, amount = 1) {
  const source = state.machines[sourceMachineId];
  const destination = state.machines[destinationMachineId];
  if (!source || !destination || source === destination || !Number.isSafeInteger(amount) || amount <= 0) return false;
  const available = source.outputs[item];
  if (!Number.isSafeInteger(available) || available < amount) return false;
  const acceptsItem = Object.values(state.recipes).some(recipe =>
    machineAccepts(destination, recipe.id) && recipe.inputs?.some(input => input.item === item));
  if (!acceptsItem) return false;
  const nextAmount = (destination.inputs[item] ?? 0) + amount;
  if (!Number.isSafeInteger(nextAmount)) return false;
  source.outputs[item] = available - amount;
  destination.inputs[item] = nextAmount;
  return true;
}
export function loadMachineInputFromInventory(state, machineId, item, amount = 1) {
  const machine = state.machines[machineId];
  if (!machine || !Number.isSafeInteger(amount) || amount <= 0 ||
      !Number.isSafeInteger(state.inventory[item]) || state.inventory[item] < amount) return false;
  if (!addMachineInput(state, machineId, item, amount)) return false;
  state.inventory[item] -= amount;
  return true;
}
export function startMachineRecipe(state, machineId, recipeId, { fromInventory = false } = {}) {
  const machine = state.machines[machineId], recipe = recipeFor(state, recipeId);
  if (!machine || !recipe || !machineAccepts(machine, recipeId) || machine.remaining > 0 ||
      Object.values(machine.outputs).some(amount => amount > 0) ||
      !Number.isFinite(recipe.duration) || recipe.duration <= 0 || !recipe.inputs?.length || !recipe.outputs?.length) return false;
  const required = new Map();
  for (const input of recipe.inputs) {
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || !(input.item in state.inventory)) return false;
    const total = (required.get(input.item) ?? 0) + input.amount;
    if (!Number.isSafeInteger(total)) return false;
    required.set(input.item, total);
  }
  if (!hasSafeRecipeOutputs(state, recipe)) return false;
  // Validate every ingredient before consuming any of them.
  for (const [item, amount] of required) {
    const buffered = machine.inputs[item] ?? 0;
    const inventory = fromInventory ? state.inventory[item] : 0;
    if (!Number.isSafeInteger(buffered) || buffered < 0 ||
        !Number.isSafeInteger(inventory) || inventory < 0) return false;
    const available = buffered + inventory;
    if (!Number.isSafeInteger(available) || available < amount) return false;
  }
  for (const [item, amount] of required) {
    const buffered = Math.min(machine.inputs[item] ?? 0, amount);
    machine.inputs[item] = (machine.inputs[item] ?? 0) - buffered;
    if (fromInventory) state.inventory[item] -= amount - buffered;
  }
  machine.currentRecipe = recipeId;
  machine.remaining = recipe.duration;
  return true;
}
export function collectMachineOutputs(state, machineId) {
  const machine = state.machines[machineId];
  if (!machine) return false;
  const entries = Object.entries(machine.outputs).filter(([, amount]) => amount > 0);
  if (!entries.length || entries.some(([item, amount]) =>
    !Number.isSafeInteger(amount) || !Number.isSafeInteger(state.inventory[item]) ||
    !Number.isSafeInteger(state.inventory[item] + amount))) return false;
  for (const [item, amount] of entries) {
    state.inventory[item] += amount;
    machine.outputs[item] = 0;
  }
  return true;
}
export function mineOre(state) {
  const input = recipeFor(state, 'smelt-ore')?.inputs?.[0];
  if (!input || !(input.item in state.inventory)) return false;
  const nextAmount = state.inventory[input.item] + 1;
  if (!Number.isSafeInteger(state.inventory[input.item]) || !Number.isSafeInteger(nextAmount)) return false;
  state.inventory[input.item] = nextAmount;
  return true;
}
export function loadOreOntoConveyor(state, queuedCount) {
  const input = recipeFor(state, 'smelt-ore')?.inputs?.[0];
  if (!input || !Number.isSafeInteger(queuedCount) || queuedCount < 0 || queuedCount >= CONVEYOR_CAPACITY ||
      !Number.isSafeInteger(state.inventory[input.item]) || state.inventory[input.item] < 1) return false;
  state.inventory[input.item]--;
  return true;
}
export function deliverOreToFurnace(state) {
  const input = recipeFor(state, 'smelt-ore')?.inputs?.[0];
  return Boolean(input && addMachineInput(state, 'furnace', input.item, 1));
}
export function startSmelting(state) { return startMachineRecipe(state, 'furnace', 'smelt-ore'); }
export function collectIngot(state) { return collectMachineOutputs(state, 'furnace'); }
export function startPressing(state) { return startMachineRecipe(state, 'press', 'press-plate', { fromInventory: true }); }
export function collectPlate(state) { return collectMachineOutputs(state, 'press'); }
export function tickFactoryMachines(state, dt) {
  const completed = { ingotReady: false, plateReady: false };
  if (!Number.isFinite(dt) || dt <= 0) return completed;
  for (const machine of Object.values(state.machines)) {
    if (machine.remaining <= 0 || !machine.currentRecipe) continue;
    machine.remaining = Math.max(0, machine.remaining - dt);
    if (machine.remaining > 0) continue;
    const recipe = recipeFor(state, machine.currentRecipe);
    const outputTotals = new Map();
    let canCommitOutputs = true;
    for (const output of recipe.outputs) {
      const total = (outputTotals.get(output.item) ?? 0) + output.amount;
      if (!Number.isSafeInteger(total)) {
        canCommitOutputs = false;
        break;
      }
      outputTotals.set(output.item, total);
    }
    if (canCommitOutputs) for (const [item, amount] of outputTotals) {
      const current = machine.outputs[item] ?? 0;
      if (!Number.isSafeInteger(current) || !Number.isSafeInteger(current + amount)) {
        canCommitOutputs = false;
        break;
      }
    }
    // Keep the completed recipe pending until its output buffer can accept every item.
    if (!canCommitOutputs) {
      machine.remaining = Number.EPSILON;
      continue;
    }
    for (const [item, amount] of outputTotals) machine.outputs[item] = (machine.outputs[item] ?? 0) + amount;
    if ([...outputTotals.keys()].some(item => item === 'ingot' || item.endsWith('-ingot'))) completed.ingotReady = true;
    if ([...outputTotals.keys()].some(item => item === 'plate' || item.endsWith('-plate'))) completed.plateReady = true;
  }
  return completed;
}