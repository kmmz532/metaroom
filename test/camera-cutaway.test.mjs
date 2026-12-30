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

test('walls and ceilings are cut without a definition, and other objects are kept', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 3.4, 4);
  camera.updateMatrixWorld(true);
  const box = (size, position) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size));
    mesh.position.set(...position);
    return mesh;
  };
  const wall = box([4, 3, 0.2], [0, 1.5, 2]);
  const ceiling = box([6, 0.1, 6], [0, 3, 0]);
  const far = box([4, 3, 0.2], [0, 1.5, -2]);
  const table = box([1, 0.8, 0.5], [0, 0.4, 1]);
  const group = new THREE.Group().add(wall, ceiling, far, table);
  group.updateMatrixWorld(true);
  const cutaway = createRoomCameraCutaway();
  const shown = () => [wall, ceiling, far, table].map((mesh) => mesh.layers.mask !== 0);
  const actor = { x: 0, y: 0, z: 0 };

  camera.position.y = 1.5;
  camera.updateMatrixWorld(true);
  cutaway.update({ group }, camera, actor, 1.6, true);
  assert.deepEqual(shown(), [false, true, true, true]);
  camera.position.set(0, 5, 1);
  camera.updateMatrixWorld(true);
  cutaway.update({ group }, camera, actor, 1.6, true);
  assert.deepEqual(shown(), [true, false, true, true]);
  cutaway.update({ group }, camera, actor, 1.6, false);
  assert.deepEqual(shown(), [true, true, true, true]);
  // 部屋のないページでは、シーン全体から探す
  camera.position.set(0, 1.5, 4);
  camera.updateMatrixWorld(true);
  cutaway.update(null, camera, actor, 1.6, true, group);
  assert.equal(shown()[0], false);
  cutaway.update({ group, cameraCutaway: false }, camera, actor, 1.6, true);
  assert.deepEqual(shown(), [true, true, true, true]);
});

test('a door made of several parts is cut as one panel, and a slanted wall is judged by its own direction', () => {
  const camera = new THREE.PerspectiveCamera();
  const leaf = [-0.6, 0, 0.6].map((x) => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2, 0.04));
    part.position.x = x;
    return part;
  });
  const door = new THREE.Group().add(...leaf);
  door.userData.panel = { width: 1.4, height: 2, depth: 0.045 };
  door.position.set(0, 1, 2);
  const slanted = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 0.2));
  slanted.position.set(-3, 1.5, -3);
  slanted.rotation.y = Math.PI / 4;
  const scene = new THREE.Group().add(door, slanted);
  scene.updateMatrixWorld(true);
  const cutaway = createRoomCameraCutaway();
  const actor = { x: 0, y: 0, z: 0 };
  const look = (x, z) => {
    camera.position.set(x, 1.5, z);
    camera.updateMatrixWorld(true);
    cutaway.update(null, camera, actor, 1.6, true, scene);
    return [leaf.map((part) => part.layers.mask !== 0), slanted.layers.mask !== 0];
  };
  assert.deepEqual(look(0, 3), [leaf.map(() => false), true]);
  assert.deepEqual(look(-4, -4), [leaf.map(() => true), false]);
  // 外接する箱には入るが、壁の手前にいる
  assert.deepEqual(look(-1.5, -1.5), [leaf.map(() => true), true]);
  cutaway.reset();
});

test('起伏を付けた地面は、壁とみなして隠さない', () => {
  const geometry = new THREE.PlaneGeometry(40, 40, 8, 8).rotateX(-Math.PI / 2);
  const { position } = geometry.attributes;
  for (let k = 0; k < position.count; k += 1) position.setY(k, Math.abs(position.getX(k)) * 0.4);
  const ground = new THREE.Mesh(geometry);
  const scene = new THREE.Group().add(ground);
  scene.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera();
  const cutaway = createRoomCameraCutaway();
  for (const at of [[0, 1.5, 4], [4, 1.5, 0]]) {
    camera.position.set(...at);
    camera.updateMatrixWorld(true);
    cutaway.update(null, camera, { x: 0, y: 0, z: 0 }, 1.6, true, scene);
    assert.notEqual(ground.layers.mask, 0);
  }
  cutaway.reset();
});
