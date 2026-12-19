// Pure Fambia Factory simulation state. Keep Three.js and MetaRoom APIs out of this module.
export const CONVEYOR_CAPACITY = 4;
export const SMELT_DURATION = 3;
export const PRESS_DURATION = 2;

export function createFactoryState() {
  return {
    inventory: { 'raw-ore': 0, 'metal-ingot': 0, 'metal-plate': 0 },
    furnace: { remaining: 0, output: 0, buffer: 0 },
    press: { remaining: 0, output: 0 }
  };
}

export function mineOre(state) {
  state.inventory['raw-ore']++;
}

export function loadOreOntoConveyor(state, queuedCount) {
  if (queuedCount >= CONVEYOR_CAPACITY || state.inventory['raw-ore'] < 1) return false;
  state.inventory['raw-ore']--;
  return true;
}

export function deliverOreToFurnace(state) {
  state.furnace.buffer++;
}

export function startSmelting(state) {
  if (state.furnace.remaining > 0 || state.furnace.buffer < 2) return false;
  state.furnace.buffer -= 2;
  state.furnace.remaining = SMELT_DURATION;
  return true;
}

export function collectIngot(state) {
  if (state.furnace.output < 1) return false;
  state.inventory['metal-ingot'] += state.furnace.output;
  state.furnace.output = 0;
  return true;
}

export function startPressing(state) {
  if (state.press.remaining > 0 || state.inventory['metal-ingot'] < 1) return false;
  state.inventory['metal-ingot']--;
  state.press.remaining = PRESS_DURATION;
  return true;
}

export function collectPlate(state) {
  if (state.press.output < 1) return false;
  state.inventory['metal-plate'] += state.press.output;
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
