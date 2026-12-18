// Collision primitives shared by movement, navigation and thrown objects.
//
// A collider is { minX, maxX, minZ, maxZ } in world space, plus optionally:
//   round: the footprint is the circle inscribed in the (square) box, not the box itself
//   topY: the height an actor can stand on
//   height: the physical top, for objects that can fly over (defaults to topY; omitted means endless)
//   minY: the physical bottom, for objects that can pass below (defaults to endless)
const circleOf = (box) => ({
  x: (box.minX + box.maxX) / 2,
  z: (box.minZ + box.maxZ) / 2,
  r: (box.maxX - box.minX) / 2
});

export function overlapsBoxXZ(pos, box, radius) {
  const inside = pos.x > box.minX - radius && pos.x < box.maxX + radius &&
    pos.z > box.minZ - radius && pos.z < box.maxZ + radius;
  if (!inside || !box.round) return inside;
  const c = circleOf(box);
  return Math.hypot(pos.x - c.x, pos.z - c.z) < c.r + radius;
}

export function resolveBoxXZ(pos, box, radius) {
  if (box.round) {
    const c = circleOf(box);
    const dx = pos.x - c.x, dz = pos.z - c.z;
    const distance = Math.hypot(dx, dz), reach = c.r + radius;
    if (distance >= reach) return false;
    // A hair beyond the surface, so rounding never leaves the actor inside.
    const scale = distance > 1e-9 ? (reach + 1e-9) / distance : 0;
    pos.x = scale ? c.x + dx * scale : c.x + reach + 1e-9;
    pos.z = scale ? c.z + dz * scale : c.z;
    return true;
  }
  const left = pos.x + radius - box.minX;
  const right = box.maxX - (pos.x - radius);
  const back = pos.z + radius - box.minZ;
  const front = box.maxZ - (pos.z - radius);
  const depth = Math.min(left, right, back, front);
  if (depth <= 0) return false;
  if (depth === left) pos.x = box.minX - radius;
  else if (depth === right) pos.x = box.maxX + radius;
  else if (depth === back) pos.z = box.minZ - radius;
  else pos.z = box.maxZ + radius;
  return true;
}

// Push a sphere out of a collider's solid shape (a box or an upright cylinder).
// Returns the contact normal { x, y, z }, or null when they do not touch.
export function resolveSphere(pos, radius, box) {
  if (!overlapsBoxXZ(pos, box, radius)) return null;
  const bottom = box.minY ?? -Infinity;
  const top = box.height ?? box.topY ?? Infinity;
  if (pos.y - radius >= top || pos.y + radius <= bottom) return null;
  let x, z, sideX, sideZ, sideDepth;
  if (box.round) {
    const c = circleOf(box);
    const dx = pos.x - c.x, dz = pos.z - c.z;
    const distance = Math.hypot(dx, dz);
    sideX = distance > 1e-9 ? dx / distance : 1;
    sideZ = distance > 1e-9 ? dz / distance : 0;
    sideDepth = c.r - distance;
    const reach = Math.min(distance, c.r);
    x = c.x + sideX * reach;
    z = c.z + sideZ * reach;
  } else {
    x = Math.min(box.maxX, Math.max(box.minX, pos.x));
    z = Math.min(box.maxZ, Math.max(box.minZ, pos.z));
    const exits = [[pos.x - box.minX, -1, 0], [box.maxX - pos.x, 1, 0], [pos.z - box.minZ, 0, -1], [box.maxZ - pos.z, 0, 1]];
    [sideDepth, sideX, sideZ] = exits.reduce((best, exit) => (exit[0] < best[0] ? exit : best));
  }
  const y = Math.min(top, Math.max(bottom, pos.y));
  const inside = sideDepth > 0 && y === pos.y;
  let normal, push;
  if (inside) {
    // The centre is within the shape: leave through the nearest face.
    const up = top - pos.y, down = pos.y - bottom;
    const depth = Math.min(sideDepth, up, down);
    normal = depth === sideDepth ? { x: sideX, y: 0, z: sideZ } : { x: 0, y: depth === up ? 1 : -1, z: 0 };
    push = depth + radius;
  } else {
    const dx = pos.x - x, dy = pos.y - y, dz = pos.z - z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance >= radius) return null;
    normal = distance > 1e-9 ? { x: dx / distance, y: dy / distance, z: dz / distance } : { x: sideX, y: 0, z: sideZ };
    push = radius - distance;
  }
  pos.x += normal.x * push;
  pos.y += normal.y * push;
  pos.z += normal.z * push;
  return normal;
}

// Inclusive bounds for an actor center; callers choose any required inset.
export function withinBoundsXZ(pos, bounds) {
  return pos.x >= bounds.minX && pos.x <= bounds.maxX && pos.z >= bounds.minZ && pos.z <= bounds.maxZ;
}
