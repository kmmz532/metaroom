import { GATE_SITES } from './gate-sites.js';
import { HOTEL_SITE } from './hotel-site.js';
import { RYOKAN_SITE } from './ryokan-site.js';

// Garden origin in world space; layout coordinates below are local to it.
export const GARDEN = { x: 0, z: -40, half: 24, north: 42 };
export const GARDEN_BOUNDS = {
  minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half,
  minZ: GARDEN.z - GARDEN.north, maxZ: GARDEN.z + GARDEN.half
};
// The return portal; every facility must be reachable on foot from here.
export const GARDEN_ENTRY = { x: GARDEN.x, z: GARDEN.z + GARDEN.half - 1 };

// Facility anchors in garden-local coordinates. The map board labels them.
export const PLACES = {
  plaza: { x: 0, z: 3.2, label: '噴水広場' },
  hotel: { x: HOTEL_SITE.x, z: HOTEL_SITE.z + 3.5, label: 'ホテル' },
  ryokan: { x: RYOKAN_SITE.x, z: RYOKAN_SITE.returnZ, label: '旅館' },
  clubroom: { x: 3, z: -22, label: '部室へ' },
  station: { x: -9.6, z: 19.5, label: '地下鉄' },
  stage: { x: 15.5, z: 13, label: 'ステージ' },
  mirror: { x: 15.4, z: 0, label: '鏡' },
  whiteboard: { x: -17.4, z: 8.5, label: 'ホワイトボード' },
  'play-lawn': { x: -13.5, z: 9.5, label: 'ボール遊び' },
  pavilion: { x: 13, z: -15, label: 'あずまや' },
  photo: { x: -14.5, z: -7, label: '撮影スポット' },
  'flower-garden': { x: -15, z: -14.1, label: '花壇' },
  lobby: { x: 0, z: 18.5, label: 'ロビーへ' },
  'ai-test': { x: -14.8, z: 0, label: 'AIテストルーム' },
  'fambia-factory': { x: -16.2, z: -25, label: 'Fambia Factory' }
};
export const DESTINATIONS = Object.entries(PLACES)
  .map(([id, p]) => ({ id, x: p.x + GARDEN.x, z: p.z + GARDEN.z }));

// Paved routes in garden-local coordinates.
//   disc { x, z, radius }: a round court; furniture may stand on it
//   ring { x, z, radius, width }: a circular promenade kept clear
//   curve { points, width }: a smoothed walk through the points, kept clear
//   rect { x, z, width, depth }: a rectangular floor; furniture may stand on it
export const GARDEN_PATHS = [
  { id: 'entry-court', kind: 'disc', x: 0, z: 19.5, radius: 3.6 },
  { id: 'plaza', kind: 'disc', x: 0, z: 0, radius: 7.5 },
  { id: 'promenade', kind: 'ring', x: 0, z: 0, radius: 12.5, width: 2.6 },
  { id: 'avenue', kind: 'curve', width: 3.2, points: [[0, 22.4], [0.9, 16], [-0.4, 10.5], [0, 6.8]] },
  { id: 'east-spoke', kind: 'curve', width: 2.4, points: [[7, 0], [9.5, 0.5], [11.6, 0]] },
  { id: 'west-spoke', kind: 'curve', width: 2.4, points: [[-7, 0], [-9.5, -0.5], [-11.6, 0]] },
  { id: 'north-spoke', kind: 'curve', width: 2.6, points: [[0, -7], [0.3, -9.5], [0, -11.6]] },
  { id: 'gate-walk', kind: 'curve', width: 2.6, points: [[0, -13.4], [0.8, -17.5], [2.6, -21], [3, -22.5]] },
  { id: 'hotel-walk', kind: 'curve', width: 2.6, points: [[-6.2, -11], [-8.4, -15.5], [-8, -21.5]] },
  { id: 'flower-walk', kind: 'curve', width: 2, points: [[-8.4, -15], [-10.4, -13.4], [-12.4, -13.2]] },
  { id: 'pavilion-walk', kind: 'curve', width: 2.2, points: [[8.84, -8.84], [9.6, -12.6], [11, -14.8]] },
  { id: 'stage-walk', kind: 'curve', width: 2.6, points: [[3.2, 19], [8, 17.2], [11.4, 14.5]] },
  { id: 'stage-link', kind: 'curve', width: 2.4, points: [[8.84, 8.84], [10.6, 10.2], [12, 11.3]] },
  { id: 'station-walk', kind: 'curve', width: 2.4, points: [[-3, 19.6], [-6.4, 19.1], [-9.4, 19.5]] },
  { id: 'station-apron', kind: 'rect', x: -10.5, z: 19.5, width: 2.6, depth: 4.4 },
  { id: 'pavilion-court', kind: 'disc', x: 15, z: -15, radius: 4 },
  { id: 'stage-court', kind: 'disc', x: 15.5, z: 13, radius: 4.6 },
  { id: 'mirror-lounge', kind: 'rect', x: 16, z: 0, width: 5, depth: 10 },
  { id: 'hotel-forecourt', kind: 'rect', x: HOTEL_SITE.x, z: HOTEL_SITE.z + 5, width: 19, depth: 8 },
  { id: 'ryokan-walk', kind: 'curve', width: 2.4, points: [[1.7, -19.7], [6, -23.1], [10.2, -25.1], [13, -26.3]] },
  { id: 'ryokan-forecourt', kind: 'rect', x: RYOKAN_SITE.x, z: -26.0, width: 11, depth: 4.3 },
  { id: 'play-court', kind: 'disc', x: -14.5, z: 8.5, radius: 4 },
  { id: 'photo-court', kind: 'disc', x: -14.5, z: -8.5, radius: 3.4 },
  { id: 'lobby-apron', kind: 'rect', x: 0, z: 23.1, width: 7, depth: 1.8 },
  { id: 'clubroom-apron', kind: 'rect', x: 3, z: -23, width: 4.6, depth: 2 },
  { id: 'lab-court', kind: 'rect', x: GATE_SITES['ai-test'].x + 1.5, z: 0, width: 4, depth: 6.4 },
  { id: 'factory-apron', kind: 'rect', x: GATE_SITES['fambia-factory'].x + 0.2, z: -25, width: 2, depth: 8 }
];
// Walks are routes that furniture must keep clear of.
export const WALKWAYS = GARDEN_PATHS.filter(p => p.kind === 'curve' || p.kind === 'ring');

// Uniform Catmull-Rom through the points, sampled about every `step` metres.
export function curvePoints(points, step = 0.25) {
  const out = [];
  const at = i => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points.at(-1));
  return out;
}

const centerlines = new WeakMap();
// The centre line of a walk as [x, z] samples; a ring is closed (first sample repeated).
export function centerline(path, step = 0.25) {
  if (!centerlines.has(path)) {
    let line;
    if (path.kind === 'ring') {
      const n = Math.ceil(2 * Math.PI * path.radius / step);
      line = Array.from({ length: n + 1 }, (_, i) => {
        const a = (i / n) * 2 * Math.PI;
        return [path.x + Math.cos(a) * path.radius, path.z + Math.sin(a) * path.radius];
      });
    } else line = curvePoints(path.points, step);
    centerlines.set(path, line);
  }
  return centerlines.get(path);
}

const segmentDistance = (x, z, [ax, az], [bx, bz]) => {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
};

// Whether a garden-local point lies on the path, widened by pad.
export function pathContains(path, x, z, pad = 0) {
  if (path.kind === 'disc') return Math.hypot(x - path.x, z - path.z) <= path.radius + pad;
  if (path.kind === 'ring') return Math.abs(Math.hypot(x - path.x, z - path.z) - path.radius) <= path.width / 2 + pad;
  if (path.kind === 'rect') return Math.abs(x - path.x) <= path.width / 2 + pad && Math.abs(z - path.z) <= path.depth / 2 + pad;
  const line = centerline(path);
  for (let i = 1; i < line.length; i++) if (segmentDistance(x, z, line[i - 1], line[i]) <= path.width / 2 + pad) return true;
  return false;
}

// What a visitor walks on at a garden-local point; y is the height of their feet.
export function surfaceAt(x, z, y = 0) {
  if (y > 0.3) return 'wood';
  if (Math.abs(x - 19.4) <= 1.4 && Math.abs(z - 13) <= 5.3) return 'wood';
  return GARDEN_PATHS.some(path => pathContains(path, x, z, 0.12)) ? 'stone' : 'grass';
}

const boxDistance = (x, z, b) => Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ));

// Colliders (world space) that stand on or within `clearance` of a walk.
export function walkwayConflicts(colliders, origin, clearance = 0.3, paths = WALKWAYS) {
  return paths.flatMap(path => {
    const line = centerline(path).map(([x, z]) => [origin.x + x, origin.z + z]);
    return colliders.filter(box => line.some(([x, z]) => boxDistance(x, z, box) < path.width / 2 + clearance))
      .map(box => ({ path: path.id, box }));
  });
}

// The narrowest free cross-section of each walk, measured across its centre line.
export function narrowWalkways(colliders, origin, minimum = 1.2, paths = WALKWAYS) {
  const step = 0.1;
  return paths.flatMap(path => {
    const line = centerline(path).map(([x, z]) => [origin.x + x, origin.z + z]);
    const half = path.width / 2;
    const near = colliders.filter(box => line.some(([x, z]) => boxDistance(x, z, box) < half));
    if (!near.length) return [];
    let worst = path.width, location = null;
    for (let i = 0; i < line.length; i++) {
      const [ax, az] = line[Math.max(0, i - 1)], [bx, bz] = line[Math.min(line.length - 1, i + 1)];
      const length = Math.hypot(bx - ax, bz - az) || 1;
      const nx = -(bz - az) / length, nz = (bx - ax) / length;
      const [x, z] = line[i];
      let run = 0, best = 0;
      for (let s = -half; s <= half + 1e-9; s += step) {
        const px = x + nx * s, pz = z + nz * s;
        const blocked = near.some(b => px >= b.minX && px <= b.maxX && pz >= b.minZ && pz <= b.maxZ);
        run = blocked ? 0 : run + step;
        best = Math.max(best, run);
      }
      if (best < worst) { worst = best; location = [x, z]; }
    }
    return worst + 1e-6 < minimum ? [{ path: path.id, width: worst, location }] : [];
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
