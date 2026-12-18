import { HOTEL_SITE } from './hotel-site.js';

// Garden origin in world space; layout coordinates below are local to it.
export const GARDEN = { x: 0, z: -40, half: 24, north: 42 };
export const GARDEN_BOUNDS = {
  minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half,
  minZ: GARDEN.z - GARDEN.north, maxZ: GARDEN.z + GARDEN.half
};
// The return portal; every facility must be reachable on foot from here.
export const GARDEN_ENTRY = { x: GARDEN.x, z: GARDEN.z + GARDEN.half - 1 };
export const DESTINATIONS = [
  { id: 'plaza', x: 0, z: 0 },
  { id: 'hotel', x: HOTEL_SITE.x, z: HOTEL_SITE.z + 3.5 },
  { id: 'clubroom', x: 3, z: -22 },
  { id: 'stage', x: 8.5, z: 16 },
  { id: 'mirror', x: 16, z: 0 },
  { id: 'whiteboard', x: -16, z: 5.8 },
  { id: 'play-lawn', x: -16, z: 12 },
  { id: 'pavilion', x: 15, z: -12 },
  { id: 'photo', x: -16, z: -6 },
  { id: 'fountain', x: -8.4, z: -15 },
  { id: 'flower-garden', x: -15, z: -14.1 }
].map(p => ({ ...p, x: p.x + GARDEN.x, z: p.z + GARDEN.z }));

export const WALKWAYS = [
  { id: 'central', x: 0, z: 0, width: 4, depth: 48 },
  { id: 'west-ring', x: -20, z: 0, width: 2.4, depth: 37.6 },
  { id: 'east-ring', x: 20, z: 0, width: 2.4, depth: 37.6 },
  { id: 'north-ring', x: 0, z: -20, width: 42, depth: 2.4 },
  { id: 'south-ring', x: 0, z: 20, width: 42, depth: 2.4 }
];

// All paved routes share the same geometry for rendering and diagnostics.
export const GARDEN_PATHS = [
  ...WALKWAYS.map(p => ({ ...p, y: p.id === 'central' ? 0.004 : 0.006 })),
  // A paved court around the fountain, joined to the north ring.
  { id: 'fountain-court', x: -5.5, z: -15, width: 7, depth: 8, y: 0.007 },
  { id: 'hotel-approach', x: -4, z: -22, width: 8, depth: 3, y: 0.008 },
  { id: 'west-cross', x: -11, z: 0, width: 26, depth: 3, y: 0.005 },
  { id: 'east-cross', x: 7, z: 0, width: 10, depth: 3, y: 0.005 },
  { id: 'clubroom-approach', x: 3, z: -19, width: 2, depth: 10, y: 0.005 },
  { id: 'clubroom-link', x: 3, z: -10, width: 2, depth: 8, y: 0.007 },
  { id: 'west-south-link', x: -10, z: 15, width: 2, depth: 12, y: 0.012 },
  ...[-1, 1].flatMap(side => [
    { id: 'outer-link-' + side, x: side * 15, z: -11, width: 12, depth: 2, y: side > 0 ? 0.011 : 0.010 },
    { id: 'north-link-' + side, x: side * 10, z: -15, width: 2, depth: 12, y: 0.012 },
    { id: 'inner-link-' + side, x: side * 10, z: 0, width: 2, depth: 20, y: 0.008 },
    { id: 'plaza-link-' + side, x: 0, z: side * 11, width: 22, depth: 2, y: 0.009 }
  ])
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

 // Measure the widest contiguous free cross-section at every obstacle boundary.
export function narrowWalkways(colliders, origin, minimum = 1.2) {
  return WALKWAYS.flatMap(path => {
    const vertical = path.depth >= path.width;
    const cross = vertical ? 'X' : 'Z';
    const along = vertical ? 'Z' : 'X';
    const center = vertical ? origin.x + path.x : origin.z + path.z;
    const axis = vertical ? origin.z + path.z : origin.x + path.x;
    const half = (vertical ? path.width : path.depth) / 2;
    const length = (vertical ? path.depth : path.width) / 2;
    const lo = center - half, hi = center + half;
    const start = axis - length, end = axis + length;
    const boxes = colliders.filter(b => b['max' + cross] > lo && b['min' + cross] < hi && b['max' + along] > start && b['min' + along] < end);
    const cuts = [...new Set([start, end, ...boxes.flatMap(b => [Math.max(start, b['min' + along]), Math.min(end, b['max' + along])])])].sort((a, b) => a - b);
    let worst = hi - lo;
    let location = start;
    for (let i = 1; i < cuts.length; i++) {
      const at = (cuts[i - 1] + cuts[i]) / 2;
      const intervals = boxes.filter(b => b['min' + along] < at && b['max' + along] > at)
        .map(b => [Math.max(lo, b['min' + cross]), Math.min(hi, b['max' + cross])]).sort((a, b) => a[0] - b[0]);
      let cursor = lo, free = 0;
      for (const [left, right] of intervals) {
        free = Math.max(free, left - cursor);
        cursor = Math.max(cursor, right);
      }
      free = Math.max(free, hi - cursor);
      if (free < worst) { worst = free; location = at; }
    }
    return worst + 1e-6 < minimum ? [{ path: path.id, width: worst, axis: along, location }] : [];
  });
}
