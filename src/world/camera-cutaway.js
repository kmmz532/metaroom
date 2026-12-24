import * as THREE from 'three';

const TARGET_HEIGHT = 0.72;
const LOWER_HEIGHT = 0.32;

function segmentEntry(from, to, bounds) {
  let low = 0, high = 1;
  for (const axis of ['x', 'y', 'z']) {
    const delta = to[axis] - from[axis];
    const min = bounds.min[axis], max = bounds.max[axis];
    if (Math.abs(delta) < 1e-8) {
      if (from[axis] < min || from[axis] > max) return null;
      continue;
    }
    const a = (min - from[axis]) / delta;
    const b = (max - from[axis]) / delta;
    low = Math.max(low, Math.min(a, b));
    high = Math.min(high, Math.max(a, b));
    if (low > high) return null;
  }
  return high >= 0 && low <= 1 ? Math.max(0, low) : null;
}

function readBounds(bounds) {
  if (bounds?.min && bounds?.max) return bounds;
  if (![bounds?.minX, bounds?.maxX, bounds?.minZ, bounds?.maxZ].every(Number.isFinite)) return null;
  return {
    min: { x: bounds.minX, y: bounds.minY ?? 0, z: bounds.minZ },
    max: { x: bounds.maxX, y: bounds.maxY ?? bounds.topY ?? Infinity, z: bounds.maxZ }
  };
}

function worldPosition(value, target) {
  if (value?.getWorldPosition) {
    value.updateWorldMatrix?.(true, false);
    return value.getWorldPosition(target);
  }
  if (value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z))
    return target.set(value.x, value.y, value.z);
  return null;
}

/**
 * Applies a room's optional cameraCutaway definition.
 *
 * Room config:
 * cameraCutaway: {
 *   parts: [{ object: wallGroup, lower?: shortWallGroup, bounds: { min, max } }],
 *   roof?: { object: roofGroup, cameraHeight: 2.7 }
 * }
 */
export function createRoomCameraCutaway() {
  let activeConfig = null;
  const originals = new Map();
  const cameraPosition = new THREE.Vector3();

  function setVisible(object, visible, allowReveal = false) {
    if (!object) return;
    if (!originals.has(object)) originals.set(object, object.visible);
    object.visible = allowReveal ? visible : originals.get(object) && visible;
  }

  function reset() {
    for (const [object, visible] of originals) object.visible = visible;
    originals.clear();
    activeConfig = null;
  }

  function update(room, camera, actor, height, enabled) {
    const config = room?.cameraCutaway;
    if (!config || !enabled || room.group?.visible === false || !worldPosition(camera, cameraPosition) ||
        !actor || ![actor.x, actor.y, actor.z, height].every(Number.isFinite)) {
      reset();
      return false;
    }
    if (config !== activeConfig) {
      reset();
      activeConfig = config;
    }

    const target = { x: actor.x, y: actor.y + height * TARGET_HEIGHT, z: actor.z };
    const lower = { x: actor.x, y: actor.y + height * LOWER_HEIGHT, z: actor.z };
    const dx = cameraPosition.x - actor.x, dz = cameraPosition.z - actor.z;
    const length = Math.hypot(dx, dz) || 1;
    const shoulder = Math.min(0.22, height * 0.16);
    const left = { ...target, x: target.x - dz / length * shoulder, z: target.z + dx / length * shoulder };
    const right = { ...target, x: target.x + dz / length * shoulder, z: target.z - dx / length * shoulder };

    for (const part of config.parts ?? []) {
      const bounds = readBounds(part.bounds);
      if (!bounds || !part.object) continue;
      const cut = [target, lower, left, right].some((point) => {
        const entry = segmentEntry(cameraPosition, point, bounds);
        return entry !== null && entry < 0.995;
      });
      setVisible(part.object, !cut);
      if (part.lower) setVisible(part.lower, cut, true);
    }

    if (config.roof?.object) {
      setVisible(config.roof.object, cameraPosition.y <= (config.roof.cameraHeight ?? Infinity));
    }
    return true;
  }

  return { update, reset };
}

export { segmentEntry as cameraCutawaySegmentEntry };
