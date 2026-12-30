import { circleOf, colliderBottom, colliderTop } from './collision.js';
import { polygonContact, polygonInterval } from './polygon.js';

const EPSILON = 1e-8;
const finitePoint = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y) && Number.isFinite(p?.z);

// Open interior of a slab, in segment parameter space. Parallel rays that
// merely follow a face do not intersect the solid interior.
function slab(start, delta, min, max) {
  if (delta === 0) return start > min && start < max ? [-Infinity, Infinity] : null;
  const a = (min - start) / delta, b = (max - start) / delta;
  return [Math.min(a, b), Math.max(a, b)];
}

function circleInterval(x, z, dx, dz, radius) {
  const a = dx * dx + dz * dz;
  const b = x * dx + z * dz;
  const c = x * x + z * z - radius * radius;
  if (a === 0) return c < 0 ? [-Infinity, Infinity] : null;
  const discriminant = b * b - a * c;
  if (discriminant <= 0) return null;
  const root = Math.sqrt(discriminant);
  return [(-b - root) / a, (-b + root) / a];
}

function intersect(...intervals) {
  let start = 0, end = 1;
  for (const interval of intervals) {
    if (!interval) return null;
    start = Math.max(start, interval[0]);
    end = Math.min(end, interval[1]);
    if (end <= start) return null;
  }
  return [start, end];
}

function validCollider(box) {
  return box && Number.isFinite(box.minX) && Number.isFinite(box.maxX) &&
    Number.isFinite(box.minZ) && Number.isFinite(box.maxZ) &&
    box.minX <= box.maxX && box.minZ <= box.maxZ &&
    colliderBottom(box) <= colliderTop(box);
}

function interior(point, box) {
  if (!(point.y > colliderBottom(box) && point.y < colliderTop(box) &&
      point.x > box.minX && point.x < box.maxX &&
      point.z > box.minZ && point.z < box.maxZ)) return false;
  if (box.polygon) return polygonContact(point, box.polygon).gap < 0;
  if (!box.round) return true;
  const c = circleOf(box);
  const d = (point.x - c.x) ** 2 + (point.z - c.z) ** 2;
  return d < c.r ** 2 && (c.inner === 0 || d > c.inner ** 2);
}

// A box, prism or cylinder has one solid interval; a hollow cylinder can have two.
// A single-point touch (including the endpoint on a near surface) is not an
// obstruction. No rendering objects or Three.js raycasters are needed.
function solidIntervals(from, delta, box) {
  const y = slab(from.y, delta.y, colliderBottom(box), colliderTop(box));
  if (!y) return [];
  const x = slab(from.x, delta.x, box.minX, box.maxX);
  const z = slab(from.z, delta.z, box.minZ, box.maxZ);
  const bounds = intersect(x, y, z);
  if (!bounds) return [];
  if (box.polygon) {
    const through = intersect(bounds, polygonInterval(from.x, from.z, delta.x, delta.z, box.polygon));
    return through ? [through] : [];
  }
  if (!box.round) return [bounds];
  const c = circleOf(box);
  const cx = from.x - c.x, cz = from.z - c.z;
  const outer = intersect(bounds, circleInterval(cx, cz, delta.x, delta.z, c.r));
  if (!outer) return [];
  if (c.inner <= 0) return [outer];
  const hole = circleInterval(cx, cz, delta.x, delta.z, c.inner);
  if (!hole || hole[1] <= outer[0] || hole[0] >= outer[1]) return [outer];
  return [[outer[0], Math.min(outer[1], hole[0])], [Math.max(outer[0], hole[1]), outer[1]]]
    .filter(([start, end]) => end > start);
}

// A wall may be represented by a zero-thickness rectangular collider.
// Crossing its interior blocks, while touching an edge or travelling along
// the sheet does not. Degenerate lines/points are not occluding surfaces.
function crossesSheet(from, delta, box) {
  const axes = [
    ['x', box.minX, box.maxX],
    ['y', colliderBottom(box), colliderTop(box)],
    ['z', box.minZ, box.maxZ]
  ];
  const flat = axes.filter(([, min, max]) => min === max);
  if (flat.length !== 1) return false;
  const [axis, value] = flat[0];
  if (!Number.isFinite(value) || delta[axis] === 0) return false;
  const t = (value - from[axis]) / delta[axis];
  if (t <= EPSILON || t >= 1 - EPSILON) return false;
  const p = { x: from.x + t * delta.x, y: from.y + t * delta.y, z: from.z + t * delta.z };
  for (const [key, min, max] of axes)
    if (key !== axis && !(p[key] > min && p[key] < max)) return false;
  if (box.polygon) return axis === 'y' && polygonContact(p, box.polygon).gap < 0;
  if (!box.round) return true;
  if (axis !== 'y') return false;
  const c = circleOf(box);
  const d = (p.x - c.x) ** 2 + (p.z - c.z) ** 2;
  return d < c.r ** 2 && (c.inner === 0 || d > c.inner ** 2);
}

// The provider returns the current logical colliders (including moving ones).
// This query owns neither rendering state nor collider lifetime.
export class ColliderQuery {
  #colliders;

  constructor(colliders = () => []) {
    this.#colliders = colliders;
  }

  findOccluder(from, to, { allowTargetInterior = false, ignore = null } = {}) {
    if (!finitePoint(from) || !finitePoint(to)) return null;
    const delta = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    if (Math.hypot(delta.x, delta.y, delta.z) <= EPSILON) return null;
    for (const box of this.#colliders() ?? []) {
      if (!box) continue;
      // 線の範囲に触れない物を先に除く。部屋の物をすべて調べるため、軽い比較から行う
      if (Math.max(from.x, to.x) <= box.minX || Math.min(from.x, to.x) >= box.maxX ||
          Math.max(from.z, to.z) <= box.minZ || Math.min(from.z, to.z) >= box.maxZ ||
          Math.max(from.y, to.y) <= colliderBottom(box) || Math.min(from.y, to.y) >= colliderTop(box)) continue;
      // 柔らかい判定（身体など）は操作を遮らない
      if (!validCollider(box) || box.blocksInteraction === false || box.mode === 'soft' || ignore?.(box)) continue;
      if (box.minX === box.maxX || box.minZ === box.maxZ || colliderBottom(box) === colliderTop(box)) {
        if (crossesSheet(from, delta, box)) return box;
        continue;
      }
      for (const [start, end] of solidIntervals(from, delta, box)) {
        if (end - start <= EPSILON) continue;
        // Point anchors may sit inside a piece of furniture. Only the final
        // solid interval containing that anchor is excused, not a rim or wall
        // encountered earlier along the same ray.
        if (end === 1 && interior(to, box) &&
            (typeof allowTargetInterior === 'function' ? allowTargetInterior(box) : allowTargetInterior)) continue;
        return box;
      }
    }
    return null;
  }
}
