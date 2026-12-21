import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { apertureIntersectsFrustum, measurePortalApertureCandidates } from '../experiments/portal-visibility/visibility.js';

function cameraAtOrigin() {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 30);
  camera.position.set(0, 0, 0);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld(true);
  return camera;
}

function apertureAt(x, y, z, width = 2, height = 2) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  );
  mesh.position.set(x, y, z);
  mesh.updateMatrixWorld(true);
  return mesh;
}

test('aperture in front of the camera intersects the clip volume', () => {
  assert.equal(apertureIntersectsFrustum(cameraAtOrigin(), apertureAt(0, 0, -5)), true);
});

test('aperture outside the horizontal frustum is rejected', () => {
  assert.equal(apertureIntersectsFrustum(cameraAtOrigin(), apertureAt(20, 0, -5)), false);
});

test('aperture behind the camera is rejected', () => {
  assert.equal(apertureIntersectsFrustum(cameraAtOrigin(), apertureAt(0, 0, 5)), false);
});

test('partially clipped aperture remains a candidate', () => {
  assert.equal(apertureIntersectsFrustum(cameraAtOrigin(), apertureAt(3.4, 0, -5, 2, 2)), true);
});

test('only direct portals from current Area are measured; unknown apertures remain conservative', () => {
  const camera = cameraAtOrigin();
  const portals = [
    { id: 'front', areas: ['current', 'front-area'], aperture: apertureAt(0, 0, -5) },
    { id: 'side', areas: ['current', 'side-area'], aperture: apertureAt(20, 0, -5) },
    { id: 'unknown', areas: ['current', 'unknown-area'] },
    { id: 'not-connected', areas: ['front-area', 'far-area'], aperture: apertureAt(0, 0, -4) },
    { id: 'missing-area', areas: ['current', 'missing'], aperture: apertureAt(0, 0, -3) },
    { id: 'bad', areas: ['current'] }
  ];
  let time = 5;
  const result = measurePortalApertureCandidates({
    camera,
    portals,
    currentAreaId: 'current',
    areaIds: ['current', 'front-area', 'side-area', 'unknown-area'],
    now: () => (time += 0.5)
  });

  assert.deepEqual(result.candidateAreaIds, ['front-area', 'unknown-area']);
  assert.deepEqual(result.frustumPortalIds, ['front']);
  assert.deepEqual(result.outsideFrustumPortalIds, ['side']);
  assert.deepEqual(result.unknownAperturePortalIds, ['unknown']);
  assert.deepEqual(result.invalidPortalIds, ['missing-area', 'bad']);
  assert.equal(result.searchMs, 0.5);
});

test('non-planar aperture metadata is unknown rather than treated as outside', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.2), new THREE.MeshBasicMaterial());
  mesh.position.set(0, 0, -5);
  assert.equal(apertureIntersectsFrustum(cameraAtOrigin(), mesh), null);
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentAreaId: 'current',
    portals: [{ id: 'malformed-aperture', areas: ['current', 'destination'], aperture: mesh }]
  });
  assert.deepEqual(result.candidateAreaIds, ['destination']);
  assert.deepEqual(result.unknownAperturePortalIds, ['malformed-aperture']);
});

test('aperture transform inherited from an Area Group is included', () => {
  const group = new THREE.Group();
  group.position.set(0, 0, -5);
  const aperture = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial());
  group.add(aperture);
  assert.equal(apertureIntersectsFrustum(cameraAtOrigin(), aperture), true);
});

test('missing camera is an unknown candidate rather than a false negative', () => {
  const result = measurePortalApertureCandidates({
    currentAreaId: 'current',
    portals: [{ id: 'to-destination', areas: ['current', 'destination'] }]
  });
  assert.deepEqual(result.candidateAreaIds, ['destination']);
  assert.deepEqual(result.unknownAperturePortalIds, ['to-destination']);
});
