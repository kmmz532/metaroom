import * as THREE from 'three';

const CLIP_EPSILON = 1e-8;
const AREA_EPSILON = 1e-10;

function clipPolygon(polygon, distance) {
  if (!polygon.length) return [];
  const result = [];
  let previous = polygon[polygon.length - 1];
  let previousDistance = distance(previous);

  for (const current of polygon) {
    const currentDistance = distance(current);
    const previousInside = previousDistance >= -CLIP_EPSILON;
    const currentInside = currentDistance >= -CLIP_EPSILON;

    if (previousInside !== currentInside) {
      const denominator = previousDistance - currentDistance;
      const amount = Math.abs(denominator) > Number.EPSILON ? previousDistance / denominator : 0;
      result.push(previous.clone().lerp(current, THREE.MathUtils.clamp(amount, 0, 1)));
    }
    if (currentInside) result.push(current.clone());

    previous = current;
    previousDistance = currentDistance;
  }
  return result;
}

function clipAgainstPlanes(polygon, planes) {
  let clipped = polygon;
  for (const plane of planes) {
    clipped = clipPolygon(clipped, point => plane.distanceToPoint(point));
    if (clipped.length < 3) return [];
  }
  return clipped;
}

function polygonArea(polygon) {
  if (polygon.length < 3) return 0;
  const origin = polygon[0];
  const area = new THREE.Vector3();
  for (let i = 1; i < polygon.length - 1; i++) {
    const a = new THREE.Vector3().subVectors(polygon[i], origin);
    const b = new THREE.Vector3().subVectors(polygon[i + 1], origin);
    area.add(new THREE.Vector3().crossVectors(a, b));
  }
  return area.length() * 0.5;
}

function apertureVertices(aperture) {
  if (!aperture?.isMesh || !aperture.geometry) return null;
  const geometry = aperture.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds || bounds.isEmpty()) return null;

  const values = [
    bounds.min.x, bounds.min.y, bounds.min.z,
    bounds.max.x, bounds.max.y, bounds.max.z
  ];
  if (!values.every(Number.isFinite)) return null;

  const width = bounds.max.x - bounds.min.x;
  const height = bounds.max.y - bounds.min.y;
  const depth = bounds.max.z - bounds.min.z;
  if (width <= CLIP_EPSILON || height <= CLIP_EPSILON || depth > CLIP_EPSILON) return null;

  aperture.updateWorldMatrix(true, false);
  const z = (bounds.min.z + bounds.max.z) * 0.5;
  return [
    new THREE.Vector3(bounds.min.x, bounds.min.y, z),
    new THREE.Vector3(bounds.max.x, bounds.min.y, z),
    new THREE.Vector3(bounds.max.x, bounds.max.y, z),
    new THREE.Vector3(bounds.min.x, bounds.max.y, z)
  ].map(point => point.applyMatrix4(aperture.matrixWorld));
}

function cameraFrustum(camera) {
  camera.updateMatrixWorld(true);
  const projectionView = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return new THREE.Frustum().setFromProjectionMatrix(projectionView);
}

function apertureClipPlanes(cameraPosition, polygon) {
  if (polygon.length < 3) return null;
  const center = polygon.reduce((sum, point) => sum.add(point), new THREE.Vector3()).multiplyScalar(1 / polygon.length);
  const planes = [];
  const apertureNormal = new THREE.Vector3();
  for (let i = 1; i < polygon.length - 1; i++) {
    apertureNormal.crossVectors(
      new THREE.Vector3().subVectors(polygon[i], polygon[0]),
      new THREE.Vector3().subVectors(polygon[i + 1], polygon[0])
    );
    if (apertureNormal.lengthSq() > CLIP_EPSILON * CLIP_EPSILON) break;
  }
  if (apertureNormal.lengthSq() <= CLIP_EPSILON * CLIP_EPSILON) return null;
  apertureNormal.normalize();
  if (apertureNormal.dot(new THREE.Vector3().subVectors(center, cameraPosition)) < 0) apertureNormal.negate();
  planes.push(new THREE.Plane().setFromNormalAndCoplanarPoint(apertureNormal, center));

  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const normal = new THREE.Vector3().subVectors(a, cameraPosition)
      .cross(new THREE.Vector3().subVectors(b, cameraPosition));
    if (normal.lengthSq() <= CLIP_EPSILON * CLIP_EPSILON) return null;

    const plane = new THREE.Plane().setFromCoplanarPoints(cameraPosition, a, b);
    if (!Number.isFinite(plane.normal.lengthSq()) || plane.normal.lengthSq() <= CLIP_EPSILON) return null;
    if (plane.distanceToPoint(center) < 0) plane.negate();
    planes.push(plane);
  }
  return planes;
}

/**
 * Clips a rectangular aperture against a world-space view volume.
 * A null result means the aperture metadata or camera is not safe to classify.
 */
export function clipApertureToView(camera, aperture, planes = null) {
  if (!camera?.isCamera) return null;
  const vertices = apertureVertices(aperture);
  if (!vertices) return null;
  camera.updateMatrixWorld(true);
  const viewPlanes = planes ?? cameraFrustum(camera).planes;
  const clipped = clipAgainstPlanes(vertices, viewPlanes);
  if (clipped.length < 3 || polygonArea(clipped) <= AREA_EPSILON) return [];
  return clipped;
}

/**
 * Tests whether a rectangular aperture overlaps the camera clip volume.
 * This is a frustum test only: it does not test walls or other occluders.
 */
export function apertureIntersectsFrustum(camera, aperture) {
  const clipped = clipApertureToView(camera, aperture);
  return clipped === null ? null : clipped.length >= 3;
}

/**
 * Recursively measures Areas visible through connected rectangular apertures.
 * Each child view volume is clipped by the camera frustum and every ancestor
 * aperture cone. This is still not an occlusion test: opaque scene geometry,
 * doors, transparent surfaces and other blockers are not considered.
 *
 * Unknown apertures are conservatively included and traversed without adding
 * a clipping cone. Limits bound work; no scene visibility is modified.
 */
export function measurePortalApertureCandidates({
  camera,
  portals = [],
  currentAreaId,
  areaIds = null,
  maxDepth = 3,
  maxAreas = 64,
  maxPaths = 256,
  now = () => globalThis.performance?.now?.() ?? Date.now()
} = {}) {
  const startedAt = now();
  const validPortals = Array.isArray(portals) ? portals : [];
  const knownAreas = Array.isArray(areaIds) ? new Set(areaIds) : null;
  const candidateAreaIds = new Set();
  const frustumPortalIds = new Set();
  const outsideFrustumPortalIds = new Set();
  const unknownAperturePortalIds = new Set();
  const invalidPortalIds = new Set();
  const basePlanes = camera?.isCamera ? cameraFrustum(camera).planes : null;
  const cameraPosition = camera?.isCamera
    ? camera.getWorldPosition(new THREE.Vector3())
    : null;
  let pathsVisited = 0;
  let truncated = false;

  const visit = (areaId, viewPlanes, pathAreas, depth) => {
    if (depth >= maxDepth) {
      truncated ||= validPortals.some(portal => {
        const connected = portal?.areas;
        if (!Array.isArray(connected) || connected.length !== 2 || !connected.includes(areaId)) return false;
        const destinationId = connected[0] === areaId ? connected[1] : connected[0];
        if (pathAreas.has(destinationId) || (knownAreas && !knownAreas.has(destinationId))) return false;
        if (!camera || !basePlanes) return true;
        const clipped = clipApertureToView(camera, portal.aperture, viewPlanes);
        return clipped === null || clipped.length > 0;
      });
      return;
    }

    for (const portal of validPortals) {
      const id = String(portal?.id ?? '(unnamed)');
      const connected = portal?.areas;
      if (!Array.isArray(connected) || connected.length !== 2 || connected[0] === connected[1]) {
        invalidPortalIds.add(id);
        continue;
      }
      if (!connected.includes(areaId)) continue;

      const destinationId = connected[0] === areaId ? connected[1] : connected[0];
      if (pathAreas.has(destinationId)) continue;
      if (knownAreas && !knownAreas.has(destinationId)) {
        invalidPortalIds.add(id);
        continue;
      }

      const clipped = camera && basePlanes
        ? clipApertureToView(camera, portal.aperture, viewPlanes)
        : null;
      if (clipped !== null && clipped.length === 0) {
        outsideFrustumPortalIds.add(id);
        continue;
      }

      if (candidateAreaIds.size >= maxAreas || pathsVisited >= maxPaths) {
        truncated = true;
        return;
      }

      pathsVisited++;
      candidateAreaIds.add(destinationId);

      let nextPlanes = viewPlanes;
      if (clipped === null) {
        unknownAperturePortalIds.add(id);
      } else {
        frustumPortalIds.add(id);
        const conePlanes = apertureClipPlanes(cameraPosition, clipped);
        if (conePlanes) nextPlanes = [...viewPlanes, ...conePlanes];
        else unknownAperturePortalIds.add(id);
      }

      const nextPath = new Set(pathAreas);
      nextPath.add(destinationId);
      visit(destinationId, nextPlanes, nextPath, depth + 1);
    }
  };

  if (currentAreaId != null) {
    visit(currentAreaId, basePlanes ?? [], new Set([currentAreaId]), 0);
  }

  return {
    currentAreaId,
    candidateAreaIds: [...candidateAreaIds],
    candidateAreaCount: candidateAreaIds.size,
    frustumPortalIds: [...frustumPortalIds],
    frustumPortalCount: frustumPortalIds.size,
    outsideFrustumPortalIds: [...outsideFrustumPortalIds],
    outsideFrustumPortalCount: outsideFrustumPortalIds.size,
    unknownAperturePortalIds: [...unknownAperturePortalIds],
    unknownApertureCount: unknownAperturePortalIds.size,
    invalidPortalIds: [...invalidPortalIds],
    invalidPortalCount: invalidPortalIds.size,
    pathsVisited,
    truncated,
    searchMs: Math.max(0, now() - startedAt)
  };
}
