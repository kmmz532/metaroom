import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { InteractionReach, frontOf } from '../src/interaction/interaction-reach.js';
import { createLines } from '../src/plugins/debug/placement-view.js';
import { auditPlacements } from '../src/world/placement-audit.js';
import { findOverlaps } from '../src/world/overlap-check.js';

test('front を指定した操作は、裏側からは使えず、理由が分かる', () => {
  const position = new THREE.Vector3(0, 0, 1);
  const reach = new InteractionReach({ position: () => position });
  const action = { target: { x: 0, y: 1, z: 0 }, front: 0 };
  assert.equal(reach.obstacle(action), null);
  position.z = -1;
  assert.deepEqual(reach.obstacle(action), { reason: 'behind' });
  assert.equal(reach.hasClearReach({ ...action, front: undefined }), true);
  // 遮蔽を調べない操作にも、側の指定は効く
  assert.equal(reach.hasClearReach({ ...action, occlusion: false }), false);
});

test('front は対象の向き・角度・ベクトル・関数で指定できる', () => {
  const board = new THREE.Object3D();
  board.rotation.y = Math.PI / 2;
  assert.ok(Math.abs(frontOf({ target: board, front: true }).x - 1) < 1e-9);
  assert.ok(Math.abs(frontOf({ front: () => Math.PI / 2 }).x - 1) < 1e-9);
  assert.deepEqual(frontOf({ front: { x: 0, z: -1 } }), { x: 0, z: -1 });
  assert.equal(frontOf({}), null);
});

test('遮られた操作は、遮った物を返す', () => {
  const wall = { id: 'wall', minX: -1, maxX: 1, minZ: 0.4, maxZ: 0.6, topY: 3 };
  const reach = new InteractionReach({ position: () => new THREE.Vector3(0, 0, 1), colliders: () => [wall] });
  assert.deepEqual(reach.obstacle({ target: { x: 0, y: 1, z: 0 } }), { reason: 'occluded', collider: wall });
});

test('配置診断は、問題のある位置を返す', () => {
  const { warnings } = auditPlacements({
    rooms: [['a', { colliders: () => [{ id: 'box', minX: -3, maxX: 3, minZ: 0.1, maxZ: 3, topY: 2 }] }]],
    seatsByRoom: { a: [{ id: 'chair', x: 0, wz: 0, seatY: 0.4, faceYaw: 0 }] }
  });
  assert.deepEqual(warnings.map(({ targetId, position }) => [targetId, position]), [['chair', [0, 0.4, 0]]]);
});

test('高さの上限がないコライダーも、有限の線で描く', () => {
  const lines = createLines();
  lines.collider({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }, 0xffffff, 0);
  lines.collider({ minX: 0, maxX: 1, minZ: 0, maxZ: 1, round: true, minY: 5, topY: 6 }, 0xffffff, 0); // 頭上の物は描かない
  assert.equal(lines.positions.length, 12 * 2 * 3);
  assert.ok(lines.positions.every(Number.isFinite));
});

test('色の違う面の重なりを見つけ、skip の中は調べない', () => {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  const box = (color, width) => new THREE.Mesh(new THREE.BoxGeometry(width, 1, 1), new THREE.MeshBasicMaterial({ color }));
  group.add(box(0xff0000, 1), box(0x00ff00, 2));
  scene.add(group);
  assert.ok(findOverlaps(scene).some(({ kind }) => kind === 'face'));
  assert.deepEqual(findOverlaps(scene, { skip: group }), []);
});
