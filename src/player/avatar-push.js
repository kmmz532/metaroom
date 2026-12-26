import { colliderBottom, colliderTop, resolveBoxXZ } from '../physics/collision.js';

const EPSILON = 1e-7;

// A soft AvatarEntity is moved by the unused part of another body's collision
// correction. Resolve that displacement against the active room's hard objects
// and boundary before committing it, rather than moving the actor through walls.
export function resolveAvatarPush(entity, dx, dz, {
  collider,
  colliders = () => [],
  clampToRoom = () => true
} = {}) {
  const position = entity?.position;
  if (!position || ![position.x, position.y, position.z, dx, dz].every(Number.isFinite)) return false;
  if (!collider || ![collider.minX, collider.maxX, collider.minZ, collider.maxZ].every(Number.isFinite)) return false;

  const radius = Math.max(collider.maxX - collider.minX, collider.maxZ - collider.minZ) / 2;
  const bodyBottom = Number.isFinite(collider.minY) ? collider.minY : position.y;
  const bodyTop = Number.isFinite(collider.height) ? collider.height : position.y + 1.7;
  const bodyHeight = bodyTop - bodyBottom;
  const distance = Math.hypot(dx, dz);
  if (!(radius > 0) || !(bodyHeight > 0) || distance <= EPSILON) return false;

  const obstacles = (typeof colliders === 'function' ? colliders() : colliders) ?? [];
  const candidate = { x: position.x, y: position.y, z: position.z };
  const startX = candidate.x, startZ = candidate.z;
  // Push distances are normally only a fraction of an avatar radius. Substeps
  // also make direct/large pushes unable to tunnel through a thin wall.
  const stepLength = Math.max(0.04, radius * 0.5);
  const steps = Math.min(128, Math.max(1, Math.ceil(distance / stepLength)));
  const stepX = dx / steps, stepZ = dz / steps;

  const clamp = () => clampToRoom(candidate, radius) !== false;
  for (let step = 0; step < steps; step++) {
    candidate.x += stepX;
    candidate.z += stepZ;

    // A few passes handle corners and intersecting furniture without recursive
    // soft-body pushes (which could otherwise form a push cycle).
    for (let pass = 0; pass < 3; pass++) {
      if (!clamp()) return false;
      let corrected = false;
      for (const obstacle of obstacles) {
        if (!obstacle || obstacle.entity === entity ||
            obstacle.mode === 'soft' || obstacle.mode === 'none') continue;
        if (candidate.x < obstacle.minX - radius || candidate.x > obstacle.maxX + radius ||
            candidate.z < obstacle.minZ - radius || candidate.z > obstacle.maxZ + radius) continue;
        if (candidate.y + bodyHeight <= colliderBottom(obstacle) + EPSILON ||
            candidate.y >= colliderTop(obstacle) - EPSILON) continue;
        if (resolveBoxXZ(candidate, obstacle, radius)) corrected = true;
      }
      if (!corrected) break;
    }
    if (!clamp()) return false;
  }

  position.x = candidate.x;
  position.z = candidate.z;
  return Math.abs(candidate.x - startX) > EPSILON || Math.abs(candidate.z - startZ) > EPSILON;
}
