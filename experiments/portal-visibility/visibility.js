import * as THREE from 'three';

const CLIP_PLANES = [
  point => point.w + point.x,
  point => point.w - point.x,
  point => point.w + point.y,
  point => point.w - point.y,
  point => point.w + point.z,
  point => point.w - point.z
];

function clipPolygon(polygon, distance) {
  if (!polygon.length) return [];
  const result = [];
  let previous = polygon[polygon.length - 1];
  let previousDistance = distance(previous);

  for (const current of polygon) {
    const currentDistance = distance(current);
    const previousInside = previousDistance >= 0;
    const currentInside = currentDistance >= 0;

    if (previousInside !== currentInside) {
      const denominator = previousDistance - currentDistance;
      const amount = Math.abs(denominator) > Number.EPSILON ? previousDistance / denominator : 0;
      result.push(new THREE.Vector4().lerpVectors(previous, current, amount));
    }
    if (currentInside) result.push(current.clone());

    previous = current;
    previousDistance = currentDistance;
  }
  return result;
}

function projectedArea(polygon) {
  if (polygon.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    if (Math.abs(a.w) < 1e-8 || Math.abs(b.w) < 1e-8) return Infinity;
    area += (a.x / a.w) * (b.y / b.w) - (b.x / b.w) * (a.y / a.w);
  }
  return Math.abs(area) * 0.5;
}

/**
 * Tests whether a rectangular aperture overlaps the camera clip volume.
 * This is a frustum test only: it does not test walls or other occluders.
 * The aperture mesh must use a local XY PlaneGeometry and remain planar.
 */
export function apertureIntersectsFrustum(camera, aperture) {
  if (!camera?.isCamera || !aperture?.isMesh || !aperture.geometry) return null;
  const geometry = aperture.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds || bounds.isEmpty()) return null;
  const width = bounds.max.x - bounds.min.x;
  const height = bounds.max.y - bounds.min.y;
  const depth = bounds.max.z - bounds.min.z;
  if (
    ![bounds.min.x, bounds.min.y, bounds.min.z, bounds.max.x, bounds.max.y, bounds.max.z].every(Number.isFinite) ||
    width <= 1e-8 ||
    height <= 1e-8 ||
    depth > 1e-8
  ) return null;

  camera.updateMatrixWorld(true);
  aperture.updateWorldMatrix(true, false);
  const projectionView = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const localToClip = new THREE.Matrix4().multiplyMatrices(projectionView, aperture.matrixWorld);
  const z = (bounds.min.z + bounds.max.z) * 0.5;
  let polygon = [
    new THREE.Vector4(bounds.min.x, bounds.min.y, z, 1),
    new THREE.Vector4(bounds.max.x, bounds.min.y, z, 1),
    new THREE.Vector4(bounds.max.x, bounds.max.y, z, 1),
    new THREE.Vector4(bounds.min.x, bounds.max.y, z, 1)
  ].map(point => point.applyMatrix4(localToClip));

  if (polygon.some(point => !Number.isFinite(point.x + point.y + point.z + point.w))) return null;
  for (const distance of CLIP_PLANES) polygon = clipPolygon(polygon, distance);
  return projectedArea(polygon) > 0;
}

/**
 * Measures directly connected Areas whose Portal aperture intersects the
 * current camera frustum. This intentionally does not recurse through portals:
 * doing so correctly requires clipping the view volume at each aperture.
 *
 * Missing/invalid aperture metadata is included conservatively as an unknown
 * candidate. No scene visibility or simulation state is modified.
 */
export function measurePortalApertureCandidates({
  camera,
  portals = [],
  currentAreaId,
  areaIds = null,
  now = () => globalThis.performance?.now?.() ?? Date.now()
} = {}) {
  const startedAt = now();
  const knownAreas = Array.isArray(areaIds) ? new Set(areaIds) : null;
  const candidateAreaIds = new Set();
  const frustumPortalIds = [];
  const outsideFrustumPortalIds = [];
  const unknownAperturePortalIds = [];
  const invalidPortalIds = [];

  for (const portal of Array.isArray(portals) ? portals : []) {
    const id = portal?.id ?? '(unnamed)';
    const connected = portal?.areas;
    if (!Array.isArray(connected) || connected.length !== 2 || connected[0] === connected[1]) {
      invalidPortalIds.push(id);
      continue;
    }
    if (!connected.includes(currentAreaId)) continue;

    const destinationId = connected[0] === currentAreaId ? connected[1] : connected[0];
    if (knownAreas && !knownAreas.has(destinationId)) {
      invalidPortalIds.push(id);
      continue;
    }

    const intersects = apertureIntersectsFrustum(camera, portal.aperture);
    if (intersects === null) {
      unknownAperturePortalIds.push(id);
      candidateAreaIds.add(destinationId);
    } else if (intersects) {
      frustumPortalIds.push(id);
      candidateAreaIds.add(destinationId);
    } else {
      outsideFrustumPortalIds.push(id);
    }
  }

  return {
    currentAreaId,
    candidateAreaIds: [...candidateAreaIds],
    candidateAreaCount: candidateAreaIds.size,
    frustumPortalIds,
    frustumPortalCount: frustumPortalIds.length,
    outsideFrustumPortalIds,
    outsideFrustumPortalCount: outsideFrustumPortalIds.length,
    unknownAperturePortalIds,
    unknownApertureCount: unknownAperturePortalIds.length,
    invalidPortalIds,
    invalidPortalCount: invalidPortalIds.length,
    searchMs: Math.max(0, now() - startedAt)
  };
}
