import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createRoomCameraCutaway, cameraCutawaySegmentEntry } from '../src/world/camera-cutaway.js';

function wallPart() {
  const object = new THREE.Group();
  const lower = new THREE.Group();
  lower.visible = false;
  return {
    object, lower,
    bounds: {
      min: { x: -1, y: 0, z: 1.8 },
      max: { x: 1, y: 3, z: 2.2 }
    }
  };
}

test('camera cutaway detects only a wall between the camera and avatar', () => {
  const bounds = {
    min: { x: -1, y: 0, z: 1.8 },
    max: { x: 1, y: 3, z: 2.2 }
  };
  assert.notEqual(cameraCutawaySegmentEntry(
    { x: 0, y: 1.5, z: 4 }, { x: 0, y: 1.1, z: 0 }, bounds
  ), null);
  assert.equal(cameraCutawaySegmentEntry(
    { x: 4, y: 1.5, z: 4 }, { x: 0, y: 1.1, z: 0 }, bounds
  ), null);
});

test('third-person cutaway hides the wall, leaves a low section, and restores it', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.5, 4);
  camera.updateMatrixWorld(true);
  const part = wallPart();
  const room = { group: { visible: true }, cameraCutaway: { parts: [part] } };
  const cutaway = createRoomCameraCutaway();

  assert.equal(cutaway.update(room, camera, { x: 0, y: 0, z: 0 }, 1.6, true), true);
  assert.equal(part.object.visible, false);
  assert.equal(part.lower.visible, true);

  cutaway.update(room, camera, { x: 0, y: 0, z: 0 }, 1.6, false);
  assert.equal(part.object.visible, true);
  assert.equal(part.lower.visible, false);
  cutaway.reset();
});

test('camera cutaway leaves unrelated walls alone and restores the previous room on room changes', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.5, 4);
  camera.updateMatrixWorld(true);
  const first = wallPart(), second = wallPart();
  const roomA = { group: { visible: true }, cameraCutaway: { parts: [first] } };
  const roomB = { group: { visible: true }, cameraCutaway: { parts: [second] } };
  const cutaway = createRoomCameraCutaway();

  cutaway.update(roomA, camera, { x: 0, y: 0, z: 0 }, 1.6, true);
  assert.equal(first.object.visible, false);
  cutaway.update(roomB, camera, { x: 0, y: 0, z: 0 }, 1.6, true);
  assert.equal(first.object.visible, true);
  assert.equal(first.lower.visible, false);
  assert.equal(second.object.visible, false);
  assert.equal(second.lower.visible, true);

  roomB.group.visible = false;
  cutaway.update(roomB, camera, { x: 0, y: 0, z: 0 }, 1.6, true);
  assert.equal(second.object.visible, true);
  assert.equal(second.lower.visible, false);
});

test('configured roof is hidden only when the third-person camera rises above its limit', () => {
  const camera = new THREE.PerspectiveCamera();
  const roof = new THREE.Group();
  const room = {
    group: { visible: true },
    cameraCutaway: { parts: [], roof: { object: roof, cameraHeight: 2.7 } }
  };
  const cutaway = createRoomCameraCutaway();
  camera.position.y = 3;
  camera.updateMatrixWorld(true);
  cutaway.update(room, camera, { x: 0, y: 0, z: 0 }, 1.6, true);
  assert.equal(roof.visible, false);
  camera.position.y = 2;
  camera.updateMatrixWorld(true);
  cutaway.update(room, camera, { x: 0, y: 0, z: 0 }, 1.6, true);
  assert.equal(roof.visible, true);
});
