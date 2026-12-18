export const WALKWAYS = [
  { id: 'central', x: 0, z: 0, width: 4, depth: 48 },
  { id: 'west-ring', x: -20, z: 0, width: 2.4, depth: 37.6 },
  { id: 'east-ring', x: 20, z: 0, width: 2.4, depth: 37.6 },
  { id: 'north-ring', x: 0, z: -20, width: 42, depth: 2.4 },
  { id: 'south-ring', x: 0, z: 20, width: 42, depth: 2.4 }
];

export function walkwayConflicts(colliders, origin, clearance = 0.3) {
  return WALKWAYS.flatMap(path => {
    const x = origin.x + path.x;
    const z = origin.z + path.z;
    return colliders.filter(box =>
      box.minX < x + path.width / 2 + clearance &&
      box.maxX > x - path.width / 2 - clearance &&
      box.minZ < z + path.depth / 2 + clearance &&
      box.maxZ > z - path.depth / 2 - clearance
    ).map(box => ({ path: path.id, box }));
  });
}

export function reachabilityGrid(colliders, bounds, start, clearance = 0.35) {
  const step = 0.5;
  const width = Math.floor((bounds.maxX - bounds.minX - 2 * clearance) / step) + 1;
  const depth = Math.floor((bounds.maxZ - bounds.minZ - 2 * clearance) / step) + 1;
  const x0 = bounds.minX + clearance;
  const z0 = bounds.minZ + clearance;
  const cell = p => {
    const x = Math.round((p.x - x0) / step);
    const z = Math.round((p.z - z0) / step);
    return x >= 0 && x < width && z >= 0 && z < depth ? z * width + x : -1;
  };
  const blocked = new Uint8Array(width * depth);
  for (let i = 0; i < blocked.length; i++) {
    const x = x0 + (i % width) * step;
    const z = z0 + Math.floor(i / width) * step;
    blocked[i] = Number(colliders.some(b => x >= b.minX - clearance - step / 2 && x <= b.maxX + clearance + step / 2 &&
      z >= b.minZ - clearance - step / 2 && z <= b.maxZ + clearance + step / 2));
  }
  const visited = new Uint8Array(blocked.length);
  const first = cell(start);
  const queue = [];
  if (first >= 0 && !blocked[first]) {
    queue.push(first);
    visited[first] = 1;
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const x = i % width;
    const neighbors = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width];
    for (const next of neighbors) {
      if (next < 0 || next >= blocked.length || blocked[next] || visited[next]) continue;
      visited[next] = 1;
      queue.push(next);
    }
  }
  return { width, depth, step, x0, z0, blocked, visited, cell };
}

export function unreachableDestinations(colliders, bounds, start, destinations, clearance = 0.35) {
  const { visited, cell } = reachabilityGrid(colliders, bounds, start, clearance);
  return destinations.filter(p => !visited[cell(p)]).map(p => p.id);
}
