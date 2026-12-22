// Pure grid layout and conveyor routing helpers for Fambia Factory.
export const FACTORY_GRID_SIZE = 1;
export const FACTORY_GRID_LIMIT = 64;
const keyOf = ({ x, z }) => `${x},${z}`;
const validCell = cell => Boolean(cell && Number.isInteger(cell.x) && Number.isInteger(cell.z) &&
  Math.abs(cell.x) <= FACTORY_GRID_LIMIT && Math.abs(cell.z) <= FACTORY_GRID_LIMIT);

export function createFactoryLayout() { return { machines: {}, occupied: {}, conveyors: [] }; }

export function placeFactoryMachine(layout, id, machineType, cell, footprint = { width: 1, depth: 1 }) {
  if (!layout || !id || !machineType || !validCell(cell) || !footprint ||
      !Number.isInteger(footprint.width) || !Number.isInteger(footprint.depth) ||
      footprint.width < 1 || footprint.depth < 1 || layout.machines[id]) return false;
  const cells = [], left = cell.x - Math.floor(footprint.width / 2), top = cell.z - Math.floor(footprint.depth / 2);
  for (let x = left; x < left + footprint.width; x++) for (let z = top; z < top + footprint.depth; z++) {
    const key = keyOf({ x, z });
    if (!validCell({ x, z }) || layout.occupied[key]) return false;
    cells.push({ x, z, key });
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
export function getFactoryMachineAt(layout, cell) {
  if (!layout?.machines || !layout?.occupied || !validCell(cell)) return null;
  const machineId = layout.occupied[keyOf(cell)];
  const machine = machineId ? layout.machines[machineId] : null;
  return machine ? { machine, cell: { x: cell.x, z: cell.z } } : null;
}
