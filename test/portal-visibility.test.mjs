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
    { id: 'front', rooms: ['current', 'front-room'], aperture: apertureAt(0, 0, -5) },
    { id: 'side', rooms: ['current', 'side-room'], aperture: apertureAt(20, 0, -5) },
    { id: 'unknown', rooms: ['current', 'unknown-room'] },
    { id: 'missing-room', rooms: ['current', 'missing'], aperture: apertureAt(0, 0, -3) },
    { id: 'bad', rooms: ['current'] }
  ];
  let time = 5;
  const result = measurePortalApertureCandidates({
    camera,
    portals,
    currentRoomId: 'current',
    areaIds: ['current', 'front-room', 'side-room', 'unknown-room'],
    now: () => (time += 0.5)
  });

  assert.deepEqual(result.candidateRoomIds, ['front-room', 'unknown-room']);
  assert.deepEqual(result.frustumPortalIds, ['front']);
  assert.deepEqual(result.outsideFrustumPortalIds, ['side']);
  assert.deepEqual(result.unknownAperturePortalIds, ['unknown']);
  assert.deepEqual(result.invalidPortalIds, ['bad', 'missing-room']);
  assert.equal(result.searchMs, 0.5);
});

test('non-planar aperture metadata is unknown rather than treated as outside', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.2), new THREE.MeshBasicMaterial());
  mesh.position.set(0, 0, -5);
  assert.equal(apertureIntersectsFrustum(cameraAtOrigin(), mesh), null);
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentRoomId: 'current',
    portals: [{ id: 'malformed-aperture', rooms: ['current', 'destination'], aperture: mesh }]
  });
  assert.deepEqual(result.candidateRoomIds, ['destination']);
  assert.deepEqual(result.unknownAperturePortalIds, ['malformed-aperture']);
});

test('aperture transform inherited from an Room Group is included', () => {
  const group = new THREE.Group();
  group.position.set(0, 0, -5);
  const aperture = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial());
  group.add(aperture);
  assert.equal(apertureIntersectsFrustum(cameraAtOrigin(), aperture), true);
});

test('missing camera is an unknown candidate rather than a false negative', () => {
  const result = measurePortalApertureCandidates({
    currentRoomId: 'current',
    portals: [{ id: 'to-destination', rooms: ['current', 'destination'] }]
  });
  assert.deepEqual(result.candidateRoomIds, ['destination']);
  assert.deepEqual(result.unknownAperturePortalIds, ['to-destination']);
});

test('recursive traversal rejects a child aperture outside its parent aperture cone', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentRoomId: 'main',
    areaIds: ['main', 'room-1', 'room-2'],
    portals: [
      { id: 'main-to-room-1', rooms: ['main', 'room-1'], aperture: apertureAt(0, 0, -5) },
      { id: 'room-1-to-room-2', rooms: ['room-1', 'room-2'], aperture: apertureAt(4, 0, -10) }
    ]
  });

  assert.deepEqual(result.candidateRoomIds, ['room-1']);
  assert.deepEqual(result.frustumPortalIds, ['main-to-room-1']);
  assert.deepEqual(result.outsideFrustumPortalIds, ['room-1-to-room-2']);
});

test('recursive traversal includes a child aperture visible through its parent opening', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentRoomId: 'main',
    areaIds: ['main', 'room-1', 'room-2'],
    portals: [
      { id: 'main-to-room-1', rooms: ['main', 'room-1'], aperture: apertureAt(0, 0, -5) },
      { id: 'room-1-to-room-2', rooms: ['room-1', 'room-2'], aperture: apertureAt(0, 0, -10) }
    ]
  });

  assert.deepEqual(result.candidateRoomIds, ['room-1', 'room-2']);
  assert.deepEqual(result.frustumPortalIds, ['main-to-room-1', 'room-1-to-room-2']);
  assert.equal(result.pathsVisited, 2);
});

test('unknown parent apertures stay conservative during recursive traversal', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentRoomId: 'main',
    areaIds: ['main', 'room-1', 'room-2'],
    portals: [
      { id: 'unknown-parent', rooms: ['main', 'room-1'] },
      { id: 'child', rooms: ['room-1', 'room-2'], aperture: apertureAt(0, 0, -10) }
    ]
  });

  assert.deepEqual(result.candidateRoomIds, ['room-1', 'room-2']);
  assert.deepEqual(result.unknownAperturePortalIds, ['unknown-parent']);
  assert.deepEqual(result.frustumPortalIds, ['child']);
});

test('recursive traversal stops at the configured depth and avoids cycles', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentRoomId: 'a',
    maxDepth: 2,
    portals: [
      { id: 'a-b', rooms: ['a', 'b'], aperture: apertureAt(0, 0, -4) },
      { id: 'b-c', rooms: ['b', 'c'], aperture: apertureAt(0, 0, -8) },
      { id: 'c-d', rooms: ['c', 'd'], aperture: apertureAt(0, 0, -12) }
    ]
  });

  assert.deepEqual(result.candidateRoomIds, ['b', 'c']);
  assert.equal(result.pathsVisited, 2);
  assert.equal(result.truncated, true);
});

test('a child portal in front of the parent opening is not visible through it', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentRoomId: 'main',
    areaIds: ['main', 'room-1', 'room-2'],
    portals: [
      { id: 'main-to-room-1', rooms: ['main', 'room-1'], aperture: apertureAt(0, 0, -5) },
      { id: 'room-1-to-room-2', rooms: ['room-1', 'room-2'], aperture: apertureAt(0, 0, -4) }
    ]
  });

  assert.deepEqual(result.candidateRoomIds, ['room-1']);
  assert.deepEqual(result.outsideFrustumPortalIds, ['room-1-to-room-2']);
});

test('recursive traversal terminates on cyclic Room graphs', () => {
  const result = measurePortalApertureCandidates({
    camera: cameraAtOrigin(),
    currentRoomId: 'a',
    maxDepth: 4,
    portals: [
      { id: 'a-b', rooms: ['a', 'b'], aperture: apertureAt(0, 0, -4) },
      { id: 'b-c', rooms: ['b', 'c'], aperture: apertureAt(0, 0, -8) },
      { id: 'c-a', rooms: ['c', 'a'], aperture: apertureAt(0, 0, -12) }
    ]
  });

  assert.deepEqual(result.candidateRoomIds, ['b', 'c']);
  assert.equal(result.truncated, false);
  assert.ok(result.pathsVisited <= 4);
});
