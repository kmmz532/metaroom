import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { findBlockedDoors, findCoveredOpenings, findMisfitDoors, findSunken } from '../src/world/standing-check.js';

const mesh = (geometry, position) => {
  const object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  object.position.set(...position);
  return object;
};

test('床の高さに中心を置いた物を、部品の持ち主の名前と共に報告する', () => {
  const floor = mesh(new THREE.BoxGeometry(6, 0.2, 6), [0, -0.1, 0]);
  const pillar = mesh(new THREE.CylinderGeometry(0.2, 0.2, 2.6), [2, 0, 0]);
  const table = mesh(new THREE.BoxGeometry(1, 0.8, 1), [-2, 0.4, 0]);
  const machine = new THREE.Group().add(mesh(new THREE.BoxGeometry(0.7, 1.7, 0.5), [0, 0, 0]));
  machine.name = '券売機';
  const outside = mesh(new THREE.BoxGeometry(1, 1, 1), [9, 0, 0]);
  const found = findSunken(new THREE.Group().add(floor, pillar, table, machine, outside));
  assert.deepEqual(found.map(({ kind, size, what }) => [kind, size, what[0]]), [['sunk', 1.3, 'Cylinder#ffffff'], ['sunk', 0.85, '券売機/Box#ffffff']]);
});

test('前後を物にふさがれた扉だけを報告する', () => {
  const door = new THREE.Group();
  door.name = 'gate';
  door.userData.passage = { width: 1.6 };
  door.position.set(0, 0, -5);
  const scene = new THREE.Group().add(door);
  const wall = (minX, maxX) => ({ minX, maxX, minZ: -5.1, maxZ: -4.9 });
  const walls = [wall(-9, -0.8), wall(0.8, 9)];
  const closed = { minX: -0.8, maxX: 0.8, minZ: -5.1, maxZ: -4.9, height: 2.1 };
  const bar = (minX, maxX) => ({ minX, maxX, minZ: -4.4, maxZ: -4, topY: 1 });
  const issues = (colliders) => findBlockedDoors(scene, colliders).map(({ what }) => what[0]);
  assert.deepEqual(issues([...walls, closed]), []);
  assert.deepEqual(issues([...walls, closed, bar(-9, -0.1), bar(0.1, 9)]), ['gate']); // すき間が体より狭い
  assert.deepEqual(issues([...walls, bar(-9, -0.4), bar(0.4, 9)]), []);
  // 外へ上がる階段は通れる。高い段は通れない
  const stairs = (rise) => [1, 2, 3, 4, 5].map((n) => ({ minX: -1.5, maxX: 1.5, minZ: -5.2 - n * 0.3, maxZ: -4.9 - n * 0.3, topY: rise * n }));
  const sides = [{ minX: -9, maxX: -1.5, minZ: -9, maxZ: -5 }, { minX: 1.5, maxX: 9, minZ: -9, maxZ: -5 }];
  assert.deepEqual(issues([...walls, ...sides, ...stairs(0.12)]), []);
  assert.deepEqual(issues([...walls, ...sides, ...stairs(0.4)]), ['gate']);
  door.rotation.y = Math.PI / 2;
  assert.deepEqual(issues([]), []);
});

test('壁の開口部と位置か大きさが合わない扉を、向きによらず報告する', () => {
  const wall = new THREE.Group();
  wall.userData = { panel: { width: 6, height: 3, depth: 0.2 }, openings: [{ left: 2.2, right: 3.8, bottom: 0, top: 2.2 }] };
  const door = new THREE.Group();
  const scene = new THREE.Group().add(wall, door);
  const gap = (x, z, width = 1.6, height = 2.2) => {
    door.position.set(x, 0, z);
    door.userData.passage = { width, height };
    return findMisfitDoors(scene).map(({ kind, size }) => [kind, size]);
  };
  assert.deepEqual(gap(0, 0), []);
  assert.deepEqual(gap(0.1, 0), [['fit', 0.1]]); // 横にずれた扉
  assert.deepEqual(gap(0, 0, 1.4), [['fit', 0.1]]); // 狭い扉
  assert.deepEqual(gap(0, 0, 1.6, 2), [['fit', 0.2]]); // 低い扉
  assert.deepEqual(gap(0.1, 1), []); // 壁から離れた扉
  wall.rotation.y = -Math.PI / 2;
  door.rotation.y = Math.PI / 2;
  assert.deepEqual(gap(0, 0), []);
  assert.deepEqual(gap(0, 0.1), [['fit', 0.1]]);
});

test('扉以外の物に覆われて見えない出入口だけを報告する', () => {
  const wall = new THREE.Group();
  wall.position.z = -3;
  wall.userData = { panel: { width: 6, height: 3, depth: 0.2 }, openings: [{ left: 2.4, right: 3.6, bottom: 0, top: 2.2 }] };
  const scene = new THREE.Group().add(wall);
  const kinds = () => findCoveredOpenings(scene).map(({ kind, what }) => [kind, what[0]]);
  assert.deepEqual(kinds(), []);
  const door = new THREE.Group().add(mesh(new THREE.BoxGeometry(1.2, 2.2, 0.05), [0, 1.1, -3]));
  door.userData.passage = { width: 1.2, height: 2.2 };
  const shelf = mesh(new THREE.BoxGeometry(0.5, 2, 0.4), [0.5, 1, -2.6]);
  scene.add(door, shelf);
  assert.deepEqual(kinds(), [], '閉じた扉と、一部を隠す棚は報告しない');
  // 部屋の内側からだけ見える半球の覆い
  const dome = mesh(new THREE.SphereGeometry(2.9, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0, 0]);
  dome.name = 'dome';
  dome.material.side = THREE.BackSide;
  scene.remove(shelf);
  scene.add(dome);
  assert.deepEqual(kinds(), [['cover', 'dome']]);
  dome.position.y = 2.6;
  assert.deepEqual(kinds(), [], '壁の上に載せた覆いは報告しない');
});
