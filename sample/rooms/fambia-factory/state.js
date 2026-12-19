// Pure Fambia Factory simulation state. Keep Three.js and MetaRoom APIs out of this module.
export const CONVEYOR_CAPACITY = 4;

const DEFAULT_DEFINITIONS = {
  items: [
    { id: 'raw-ore' },
    { id: 'metal-ingot' },
    { id: 'metal-plate' }
  ],
  recipes: [
    { id: 'smelt-ore', inputs: [{ item: 'raw-ore', amount: 2 }], outputs: [{ item: 'metal-ingot', amount: 1 }], duration: 3, machine: 'furnace' },
    { id: 'press-plate', inputs: [{ item: 'metal-ingot', amount: 1 }], outputs: [{ item: 'metal-plate', amount: 1 }], duration: 2, machine: 'press' }
  ],
  machines: [
    { id: 'furnace', accepts: ['smelt-ore'] },
    { id: 'press', accepts: ['press-plate'] }
  ]
};

const byId = definitions => Object.fromEntries(definitions.map(definition => [definition.id, definition]));

export function createFactoryState(definitions = DEFAULT_DEFINITIONS) {
  const items = definitions.items?.length ? definitions.items : DEFAULT_DEFINITIONS.items;
  const recipes = definitions.recipes?.length ? definitions.recipes : DEFAULT_DEFINITIONS.recipes;
  const machines = definitions.machines?.length ? definitions.machines : DEFAULT_DEFINITIONS.machines;
  return {
    inventory: Object.fromEntries(items.map(item => [item.id, 0])),
    recipes: byId(recipes),
    machines: byId(machines),
    furnace: { remaining: 0, output: 0, buffer: 0 },
    press: { remaining: 0, output: 0 }
  };
}

function recipeFor(state, id) {
  return state.recipes[id];
}

function machineAccepts(state, machineId, recipeId) {
  const machine = state.machines[machineId];
  return Boolean(machine && machine.accepts.includes(recipeId));
}

function inputOf(recipe) {
  return recipe?.inputs?.[0];
}

function outputOf(recipe) {
  return recipe?.outputs?.[0];
}

export function mineOre(state) {
  const input = inputOf(recipeFor(state, 'smelt-ore'));
  if (!input) return false;
  state.inventory[input.item] = (state.inventory[input.item] ?? 0) + 1;
  return true;
}

export function loadOreOntoConveyor(state, queuedCount) {
  const input = inputOf(recipeFor(state, 'smelt-ore'));
  if (!input || queuedCount >= CONVEYOR_CAPACITY || (state.inventory[input.item] ?? 0) < 1) return false;
  state.inventory[input.item]--;
  return true;
}

export function deliverOreToFurnace(state) {
  const input = inputOf(recipeFor(state, 'smelt-ore'));
  if (!input) return false;
  state.furnace.buffer += 1;
  return true;
}

export function startSmelting(state) {
  const recipe = recipeFor(state, 'smelt-ore');
  const input = inputOf(recipe);
  if (!recipe || !input || !machineAccepts(state, 'furnace', recipe.id) ||
      state.furnace.remaining > 0 || state.furnace.buffer < input.amount) return false;
  state.furnace.buffer -= input.amount;
  state.furnace.remaining = recipe.duration;
  return true;
}

export function collectIngot(state) {
  const output = outputOf(recipeFor(state, 'smelt-ore'));
  if (!output || state.furnace.output < 1) return false;
  state.inventory[output.item] = (state.inventory[output.item] ?? 0) + output.amount * state.furnace.output;
  state.furnace.output = 0;
  return true;
}

export function startPressing(state) {
  const recipe = recipeFor(state, 'press-plate');
  const input = inputOf(recipe);
  if (!recipe || !input || !machineAccepts(state, 'press', recipe.id) ||
      state.press.remaining > 0 || (state.inventory[input.item] ?? 0) < input.amount) return false;
  state.inventory[input.item] -= input.amount;
  state.press.remaining = recipe.duration;
  return true;
}

export function collectPlate(state) {
  const output = outputOf(recipeFor(state, 'press-plate'));
  if (!output || state.press.output < 1) return false;
  state.inventory[output.item] = (state.inventory[output.item] ?? 0) + output.amount * state.press.output;
  state.press.output = 0;
  return true;
}

// Advances machine timers only. Conveyor movement remains presentation-owned.
export function tickFactoryMachines(state, dt) {
  const completed = { ingotReady: false, plateReady: false };
  if (state.furnace.remaining > 0) {
    state.furnace.remaining = Math.max(0, state.furnace.remaining - dt);
    if (state.furnace.remaining === 0) {
      state.furnace.output++;
      completed.ingotReady = true;
    }
  }
  if (state.press.remaining > 0) {
    state.press.remaining = Math.max(0, state.press.remaining - dt);
    if (state.press.remaining === 0) {
      state.press.output++;
      completed.plateReady = true;
    }
  }
  return completed;
}
