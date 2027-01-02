// Pure grid layout and conveyor routing helpers for Fambia Factory.
export const FACTORY_GRID_SIZE = 1;
export const FACTORY_GRID_LIMIT = 64;
const MAX_FOOTPRINT_SIZE = FACTORY_GRID_LIMIT * 2 + 1;
const keyOf = ({ x, z }) => `${x},${z}`;
const validCell = cell => Boolean(cell && Number.isInteger(cell.x) && Number.isInteger(cell.z) &&
  Math.abs(cell.x) <= FACTORY_GRID_LIMIT && Math.abs(cell.z) <= FACTORY_GRID_LIMIT);

export function createFactoryLayout() { return { machines: {}, occupied: {}, conveyors: [] }; }

export function canPlaceFactoryMachine(layout, id, cell, footprint = { width: 1, depth: 1 }) {
  if (!layout?.machines || !layout?.occupied || !id || !validCell(cell) || !footprint ||
      !Number.isInteger(footprint.width) || !Number.isInteger(footprint.depth) ||
      footprint.width < 1 || footprint.depth < 1 ||
      footprint.width > MAX_FOOTPRINT_SIZE || footprint.depth > MAX_FOOTPRINT_SIZE ||
      layout.machines[id]) return false;
  const left = cell.x - Math.floor(footprint.width / 2);
  const top = cell.z - Math.floor(footprint.depth / 2);
  for (let x = left; x < left + footprint.width; x++) for (let z = top; z < top + footprint.depth; z++) {
    const next = { x, z };
    if (!validCell(next) || layout.occupied[keyOf(next)]) return false;
  }
  return true;
}

export function placeFactoryMachine(layout, id, machineType, cell, footprint = { width: 1, depth: 1 }) {
  if (!machineType || !canPlaceFactoryMachine(layout, id, cell, footprint)) return false;
  const cells = [], left = cell.x - Math.floor(footprint.width / 2), top = cell.z - Math.floor(footprint.depth / 2);
  for (let x = left; x < left + footprint.width; x++) for (let z = top; z < top + footprint.depth; z++) {
    const next = { x, z };
    cells.push({ ...next, key: keyOf(next) });
  }
  const machine = { id, type: machineType, cell: { ...cell }, footprint: { ...footprint }, cells: cells.map(({ x, z }) => ({ x, z })) };
  layout.machines[id] = machine;
  for (const { key } of cells) layout.occupied[key] = id;
  return machine;
}
export function removeFactoryMachine(layout, id) {
  const machine = layout?.machines?.[id];
  if (!machine) return false;
  for (const cell of machine.cells) delete layout.occupied[keyOf(cell)];
  delete layout.machines[id];
  layout.conveyors = layout.conveyors.filter(route => route.from.machine !== id && route.to.machine !== id);
  return true;
}
// Four-way breadth-first routing. Ports are free cells adjacent to machine footprints.
export function findConveyorPath(layout, start, goal) {
  if (!layout?.occupied || !validCell(start) || !validCell(goal) ||
      layout.occupied[keyOf(start)] || layout.occupied[keyOf(goal)]) return null;
  const startKey = keyOf(start), goalKey = keyOf(goal), queue = [{ ...start }], previous = new Map([[startKey, null]]);
  const routedCells = new Set((layout.conveyors ?? []).flatMap(route => route.path ?? [])
    .filter(cell => keyOf(cell) !== startKey && keyOf(cell) !== goalKey).map(keyOf));
  const directions = [{ x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }, { x: 0, z: -1 }];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head], key = keyOf(cell);
    if (key === goalKey) break;
    for (const direction of directions) {
      const next = { x: cell.x + direction.x, z: cell.z + direction.z }, nextKey = keyOf(next);
      if (!validCell(next) || previous.has(nextKey) || layout.occupied[nextKey] || routedCells.has(nextKey)) continue;
      previous.set(nextKey, key);
      queue.push(next);
    }
  }
  if (!previous.has(goalKey)) return null;
  const path = [];
  for (let key = goalKey; key !== null; key = previous.get(key)) {
    const [x, z] = key.split(',').map(Number);
    path.push({ x, z });
  }
  return path.reverse();
}
function isMachinePort(machine, port) {
  return machine.cells.some(cell => Math.abs(cell.x - port.x) + Math.abs(cell.z - port.z) === 1);
}

export function connectFactoryConveyor(layout, id, from, to) {
  if (!layout?.machines || !Array.isArray(layout.conveyors) || !id || !from || !to ||
      layout.conveyors.some(route => route.id === id) || !layout.machines[from.machine] ||
      !layout.machines[to.machine] || from.machine === to.machine || !validCell(from.port) || !validCell(to.port)) return false;
  if (!isMachinePort(layout.machines[from.machine], from.port) ||
      !isMachinePort(layout.machines[to.machine], to.port)) return false;
  // A route endpoint must not reuse a cell already occupied by another conveyor.
  const occupiedPorts = new Set(layout.conveyors.flatMap(route => route.path ?? []).map(keyOf));
  if (occupiedPorts.has(keyOf(from.port)) || occupiedPorts.has(keyOf(to.port))) return false;
  const path = findConveyorPath(layout, from.port, to.port);
  if (!path) return false;
  const route = { id, from: JSON.parse(JSON.stringify(from)), to: JSON.parse(JSON.stringify(to)), path };
  layout.conveyors.push(route);
  return route;
}

export function moveFactoryMachine(layout, id, cell) {
  const machine = layout?.machines?.[id];
  if (!machine || !validCell(cell)) return false;
  const dx = cell.x - machine.cell.x;
  const dz = cell.z - machine.cell.z;
  if (dx === 0 && dz === 0) return true;

  const cells = [];
  const left = cell.x - Math.floor(machine.footprint.width / 2);
  const top = cell.z - Math.floor(machine.footprint.depth / 2);
  for (let x = left; x < left + machine.footprint.width; x++) {
    for (let z = top; z < top + machine.footprint.depth; z++) {
      const next = { x, z };
      const owner = layout.occupied[keyOf(next)];
      if (!validCell(next) || (owner && owner !== id)) return false;
      cells.push(next);
    }
  }

  const affected = layout.conveyors.filter(route =>
    route.from.machine === id || route.to.machine === id);
  const working = {
    machines: { ...layout.machines, [id]: { ...machine, cell: { ...cell }, cells } },
    occupied: { ...layout.occupied },
    conveyors: layout.conveyors.filter(route => !affected.includes(route))
  };
  for (const oldCell of machine.cells) delete working.occupied[keyOf(oldCell)];
  for (const nextCell of cells) working.occupied[keyOf(nextCell)] = id;

  const rerouted = [];
  for (const route of affected) {
    const from = {
      ...route.from,
      port: route.from.machine === id
        ? { x: route.from.port.x + dx, z: route.from.port.z + dz }
        : { ...route.from.port }
    };
    const to = {
      ...route.to,
      port: route.to.machine === id
        ? { x: route.to.port.x + dx, z: route.to.port.z + dz }
        : { ...route.to.port }
    };
    if (!isMachinePort(working.machines[from.machine], from.port) ||
        !isMachinePort(working.machines[to.machine], to.port)) return false;
    const path = findConveyorPath(working, from.port, to.port);
    if (!path) return false;
    const nextRoute = { ...route, from, to, path };
    rerouted.push(nextRoute);
    working.conveyors.push(nextRoute);
  }

  machine.cell = { ...cell };
  machine.cells = cells;
  layout.occupied = working.occupied;
  layout.conveyors = layout.conveyors.map(route =>
    rerouted.find(next => next.id === route.id) ?? route);
  return true;
}

export function getFactoryMachineAt(layout, cell) {
  if (!layout?.machines || !layout?.occupied || !validCell(cell)) return null;
  const machineId = layout.occupied[keyOf(cell)];
  const machine = machineId ? layout.machines[machineId] : null;
  return machine ? { machine, cell: { x: cell.x, z: cell.z } } : null;
}

// Return a detached candidate layout so placement tools can render the proposed
// machine footprint and rerouted belts before committing a move.
export function previewFactoryMachineMove(layout, id, cell) {
  if (!layout?.machines?.[id] || !Array.isArray(layout.conveyors)) return null;
  const preview = {
    machines: Object.fromEntries(Object.entries(layout.machines).map(([machineId, machine]) => [
      machineId, { ...machine, cell: { ...machine.cell }, footprint: { ...machine.footprint },
        cells: machine.cells.map(entry => ({ ...entry })) }
    ])),
    occupied: { ...layout.occupied },
    conveyors: layout.conveyors.map(route => ({
      ...route,
      from: { ...route.from, port: { ...route.from.port } },
      to: { ...route.to, port: { ...route.to.port } },
      path: (route.path ?? []).map(entry => ({ ...entry }))
    }))
  };
  return moveFactoryMachine(preview, id, cell) ? preview : null;
}

export function canMoveFactoryMachine(layout, id, cell) {
  return previewFactoryMachineMove(layout, id, cell) !== null;
}
