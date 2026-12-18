// Horizontal AABB collision primitives shared by movement and navigation.
export function overlapsBoxXZ(pos, box, radius) {
  return pos.x > box.minX - radius && pos.x < box.maxX + radius &&
    pos.z > box.minZ - radius && pos.z < box.maxZ + radius;
}

export function resolveBoxXZ(pos, box, radius) {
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

// Inclusive bounds for an actor center; callers choose any required inset.
export function withinBoundsXZ(pos, bounds) {
  return pos.x >= bounds.minX && pos.x <= bounds.maxX && pos.z >= bounds.minZ && pos.z <= bounds.maxZ;
}
