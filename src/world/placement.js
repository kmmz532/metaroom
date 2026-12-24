// Placement validation (docs/v2/physics-and-collision.md): seats,
// interactables and spawns declare the space they need to be usable;
// registration/CI checks that an approach position actually exists.
// Colliders use the same shape as movement/occlusion everywhere else:
// { id?, minX, maxX, minZ, maxZ, minY?, topY?/height?, round?, inner? }.
import { colliderBottom, colliderTop, overlapsBoxXZ } from '../physics/collision.js';

const finitePose = (pose) =>
  Array.isArray(pose?.position) && pose.position.length === 3 &&
  pose.position.every(Number.isFinite);

const validCollider = (collider) =>
  collider && [collider.minX, collider.maxX, collider.minZ, collider.maxZ].every(Number.isFinite) &&
  collider.minX <= collider.maxX && collider.minZ <= collider.maxZ &&
  colliderBottom(collider) <= colliderTop(collider);

// The collider occupying a standing pose (avatar cylinder of radius/height
// with its feet at position), or null when the pose is free. Standing on
// top of a collider (feet at its topY) is free, as is passing under one
// whose minY clears the head.
export function poseBlocker(position, colliders, { radius = 0.35, height = 1.7 } = {}) {
  if (!Array.isArray(position) || position.length !== 3 || !position.every(Number.isFinite))
    return null;
  const [x, y, z] = position;
  return (colliders ?? []).find(collider =>
    validCollider(collider) &&
    colliderBottom(collider) < y + height && colliderTop(collider) > y &&
    overlapsBoxXZ({ x, z }, collider, radius)) ?? null;
}

export function checkPlacement(requirements, colliders, options = {}) {
  const issues = [];
  for (const requirement of requirements) {
    const { targetId, kind, approachPoses = [], waiver } = requirement;
    if (waiver !== undefined && !waiver?.reason) {
      issues.push({ targetId, kind: 'waiver-without-reason', severity: 'error',
        message: `${targetId}: waiver requires a reason` });
      continue;
    }
    if (waiver) continue;
    if (kind === 'spawn') {
      const [pose] = approachPoses;
      const blocker = finitePose(pose) && poseBlocker(pose.position, colliders, options);
      if (!finitePose(pose) || blocker) {
        issues.push({ targetId, kind: 'spawn-blocked', severity: 'error',
          message: `${targetId}: spawn blocked by ${blocker?.id ?? 'missing pose'}` });
      }
      continue;
    }
    const free = approachPoses.filter(pose =>
      finitePose(pose) && !poseBlocker(pose.position, colliders, options));
    if (free.length === 0) {
      const blocker = finitePose(approachPoses[0])
        ? poseBlocker(approachPoses[0].position, colliders, options)
        : null;
      issues.push({ targetId, kind: 'no-approach', severity: 'error',
        message: `${targetId}: no approach position (blocked by ${blocker?.id ?? 'none declared'})` });
    } else if (free.length === 1 && approachPoses.length > 1) {
      issues.push({ targetId, kind: 'tight-clearance', severity: 'warning',
        message: `${targetId}: only one approach position is free` });
    }
  }
  return issues;
}

// Audit existing colliders for unspecified height (the casino guard
// accident: omitted minY/height defaults to endless). Report only;
// enforcement is staged after the count is known.
export function auditColliderHeights(colliders) {
  const unspecified = colliders.filter(collider =>
    collider.minY === undefined && collider.height === undefined &&
    collider.topY === undefined && collider.fullHeight !== true);
  return {
    total: colliders.length,
    unspecified: unspecified.length,
    ids: unspecified.map(collider => collider.id ?? null)
  };
}
