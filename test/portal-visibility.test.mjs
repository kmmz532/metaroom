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

test('connected portals are measured and unknown apertures remain conservative', () => {
  const camera = cameraAtOrigin();
  const portals = [
    { id: 'front', areas: ['current', 'front-area'], aperture: apertureAt(0, 0, -5) },
    { id: 'side', areas: ['current', 'side-area'], aperture: apertureAt(20, 0, -5) },
    { id: 'unknown', areas: ['current', 'unknown-area'] },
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
  assert.deepEqual(result.invalidPortalIds, ['bad', 'missing-area']);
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

test('recursive traversal rejects a child aperture outside its parent aperture cone', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentAreaId: 'main',
    areaIds: ['main', 'room-1', 'room-2'],
    portals: [
      { id: 'main-to-room-1', areas: ['main', 'room-1'], aperture: apertureAt(0, 0, -5) },
      { id: 'room-1-to-room-2', areas: ['room-1', 'room-2'], aperture: apertureAt(4, 0, -10) }
    ]
  });

  assert.deepEqual(result.candidateAreaIds, ['room-1']);
  assert.deepEqual(result.frustumPortalIds, ['main-to-room-1']);
  assert.deepEqual(result.outsideFrustumPortalIds, ['room-1-to-room-2']);
});

test('recursive traversal includes a child aperture visible through its parent opening', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentAreaId: 'main',
    areaIds: ['main', 'room-1', 'room-2'],
    portals: [
      { id: 'main-to-room-1', areas: ['main', 'room-1'], aperture: apertureAt(0, 0, -5) },
      { id: 'room-1-to-room-2', areas: ['room-1', 'room-2'], aperture: apertureAt(0, 0, -10) }
    ]
  });

  assert.deepEqual(result.candidateAreaIds, ['room-1', 'room-2']);
  assert.deepEqual(result.frustumPortalIds, ['main-to-room-1', 'room-1-to-room-2']);
  assert.equal(result.pathsVisited, 2);
});

test('unknown parent apertures stay conservative during recursive traversal', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentAreaId: 'main',
    areaIds: ['main', 'room-1', 'room-2'],
    portals: [
      { id: 'unknown-parent', areas: ['main', 'room-1'] },
      { id: 'child', areas: ['room-1', 'room-2'], aperture: apertureAt(0, 0, -10) }
    ]
  });

  assert.deepEqual(result.candidateAreaIds, ['room-1', 'room-2']);
  assert.deepEqual(result.unknownAperturePortalIds, ['unknown-parent']);
  assert.deepEqual(result.frustumPortalIds, ['child']);
});

test('recursive traversal stops at the configured depth and avoids cycles', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentAreaId: 'a',
    maxDepth: 2,
    portals: [
      { id: 'a-b', areas: ['a', 'b'], aperture: apertureAt(0, 0, -4) },
      { id: 'b-c', areas: ['b', 'c'], aperture: apertureAt(0, 0, -8) },
      { id: 'c-d', areas: ['c', 'd'], aperture: apertureAt(0, 0, -12) }
    ]
  });

  assert.deepEqual(result.candidateAreaIds, ['b', 'c']);
  assert.equal(result.pathsVisited, 2);
  assert.equal(result.truncated, true);
});

test('a child portal in front of the parent opening is not visible through it', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentAreaId: 'main',
    areaIds: ['main', 'room-1', 'room-2'],
    portals: [
      { id: 'main-to-room-1', areas: ['main', 'room-1'], aperture: apertureAt(0, 0, -5) },
      { id: 'room-1-to-room-2', areas: ['room-1', 'room-2'], aperture: apertureAt(0, 0, -4) }
    ]
  });

  assert.deepEqual(result.candidateAreaIds, ['room-1']);
  assert.deepEqual(result.outsideFrustumPortalIds, ['room-1-to-room-2']);
});

test('recursive traversal terminates on cyclic Area graphs', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentAreaId: 'a',
    maxDepth: 4,
    portals: [
      { id: 'a-b', areas: ['a', 'b'], aperture: apertureAt(0, 0, -4) },
      { id: 'b-c', areas: ['b', 'c'], aperture: apertureAt(0, 0, -8) },
      { id: 'c-a', areas: ['c', 'a'], aperture: apertureAt(0, 0, -12) }
    ]
  });

  assert.deepEqual(result.candidateAreaIds, ['b', 'c']);
  assert.equal(result.truncated, false);
  assert.ok(result.pathsVisited <= 4);
});
