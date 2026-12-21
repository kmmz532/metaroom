// Placement validation (docs/v2/physics-and-collision.md): seats,
// interactables and spawns declare the space they need to be usable;
// registration/CI checks that an approach position actually exists.
// Colliders are boxes with intrinsic height: { id, min:[x,y,z], max:[x,y,z] }.

function overlaps(a, b) {
  return a.min[0] < b.max[0] && a.max[0] > b.min[0] &&
    a.min[1] < b.max[1] && a.max[1] > b.min[1] &&
    a.min[2] < b.max[2] && a.max[2] > b.min[2];
}

function avatarBox([x, y, z], radius, height) {
  return { min: [x - radius, y, z - radius], max: [x + radius, y + height, z + radius] };
}

export function checkPlacement(requirements, colliders, { radius = 0.35, height = 1.7 } = {}) {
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
      const blocker = pose && colliders.find(collider =>
        overlaps(avatarBox(pose.position, radius, height), collider));
      if (!pose || blocker) {
        issues.push({ targetId, kind: 'spawn-blocked', severity: 'error',
          message: `${targetId}: spawn blocked by ${blocker?.id ?? 'missing pose'}` });
      }
      continue;
    }
    const free = approachPoses.filter(pose =>
      !colliders.some(collider => overlaps(avatarBox(pose.position, radius, height), collider)));
    if (free.length === 0) {
      const blocker = approachPoses.length
        ? colliders.find(collider =>
            overlaps(avatarBox(approachPoses[0].position, radius, height), collider))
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
