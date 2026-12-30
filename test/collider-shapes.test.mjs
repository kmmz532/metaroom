import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { coversXZ, overlapsBoxXZ, resolveBoxXZ, resolveSphere } from '../src/physics/collision.js';
import { ColliderQuery } from '../src/physics/collider-query.js';
import { convexHull, polygonContact } from '../src/physics/polygon.js';
import { closestInteractionPoint } from '../src/interaction/geometry.js';
import { createSpatialQuery } from '../src/player/spatial.js';
import { poseBlocker } from '../src/world/placement.js';
import { colliderFromObject } from '../src/world/collider.js';

const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be ${expected}`);
const mesh = (geometry, [x, y, z] = [0, 0, 0], yaw = 0) => {
  const object = new THREE.Mesh(geometry);
  object.position.set(x, y, z);
  object.rotation.y = yaw;
  return object;
};
const prism = (sides, radius = 1, height = 2) => new THREE.CylinderGeometry(radius, radius, height, sides);
// 幅4・奥行き0.4の板を45度に置いた物
const slanted = () => colliderFromObject(mesh(new THREE.BoxGeometry(4, 2, 0.4), [0, 1, 0], Math.PI / 4));

test('見た目に合った形が選ばれる', () => {
  const pillar = colliderFromObject(mesh(prism(32, 0.4, 1.2), [2, 0.6, -3], 0.3));
  assert.equal(pillar.round, true);
  near(pillar.minX, 1.6, 1e-3);
  near(pillar.maxZ, -2.6, 1e-3);
  near(pillar.topY, 1.2);
  assert.equal(colliderFromObject(mesh(new THREE.SphereGeometry(0.5, 32, 24), [0, 0.5, 0])).round, true);
  assert.equal(colliderFromObject(mesh(new THREE.SphereGeometry(0.5, 128, 64), [0, 0.5, 0], 0.1)).round, true);

  assert.equal(slanted().polygon.length, 4);
  assert.equal(slanted().round, undefined);
  for (const sides of [3, 5, 6, 8])
    assert.equal(colliderFromObject(mesh(prism(sides), [0, 1, 0], 0.2)).polygon.length, sides);

  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const box = colliderFromObject(mesh(new THREE.BoxGeometry(1, 2, 3), [0, 1, 0], yaw));
    assert.deepEqual(Object.keys(box).sort(), ['maxX', 'maxZ', 'minX', 'minY', 'minZ', 'topY']);
  }
  // つぶした円柱は円ではない
  const oval = mesh(prism(32), [0, 1, 0]);
  oval.scale.x = 2;
  assert.ok(colliderFromObject(oval).polygon.length > 8);
});

test('余白は形を保って広がる', () => {
  const plain = slanted();
  const grown = colliderFromObject(mesh(new THREE.BoxGeometry(4, 2, 0.4), [0, 1, 0], Math.PI / 4), { margin: 0.1 });
  assert.equal(grown.polygon.length, 4);
  near(polygonContact({ x: 0, z: 0 }, grown.polygon).gap, polygonContact({ x: 0, z: 0 }, plain.polygon).gap - 0.1);
  near(colliderFromObject(mesh(prism(32), [0, 1, 0]), { margin: 0.1 }).maxX, 1.1);
});

test('円柱と斜めの板は、外接する箱の角では止まらない', () => {
  const pillar = colliderFromObject(mesh(prism(32), [0, 1, 0]));
  const corner = { x: 0.95, z: 0.95 };
  assert.equal(resolveBoxXZ({ ...corner }, pillar, 0.3), false);
  const wall = slanted();
  assert.ok(corner.x < wall.maxX && corner.z < wall.maxZ);
  assert.equal(resolveBoxXZ({ ...corner }, wall, 0.3), false);
  assert.equal(overlapsBoxXZ(corner, wall, 0.3), false);
  assert.equal(poseBlocker([corner.x, 0, corner.z], [wall]), null);
  assert.equal(poseBlocker([0.1, 0, 0.1], [wall]), wall);
});

test('多角形からは最も近い辺へ、半径の分だけ離れる', () => {
  for (const collider of [slanted(), colliderFromObject(mesh(prism(3), [0, 1, 0], 0.4))]) {
    for (let i = 0; i < 200; i++) {
      const pos = { x: Math.sin(i * 12.9) * 1.6, z: Math.sin(i * 78.2) * 1.6 };
      const before = { ...pos };
      const moved = resolveBoxXZ(pos, collider, 0.3);
      assert.equal(moved, overlapsBoxXZ(before, collider, 0.3));
      assert.equal(overlapsBoxXZ(pos, collider, 0.3), false);
      if (moved) near(polygonContact(pos, collider.polygon).gap, 0.3);
    }
  }
});

test('頂点の並びの向きによらず同じ結果になる', () => {
  const { polygon } = slanted();
  for (const pos of [{ x: 0.1, z: 0 }, { x: 1, z: 1 }, { x: 2, z: -2 }])
    assert.deepEqual(
      Object.values(polygonContact(pos, polygon)).map((n) => n.toFixed(6)),
      Object.values(polygonContact(pos, [...polygon].reverse())).map((n) => n.toFixed(6)));
});

test('遮蔽・最近点・足場・投げた物が同じ形を使う', () => {
  const wall = slanted();
  const query = new ColliderQuery(() => [wall]);
  const at = (x, z, y = 1) => ({ x, y, z });
  assert.equal(query.findOccluder(at(-1, -1), at(1, 1)), wall);
  assert.equal(query.findOccluder(at(1, 1), at(-1, -1)), wall);
  assert.equal(query.findOccluder(at(0.5, 1.5), at(1.5, 0.5)), null);
  assert.equal(query.findOccluder(at(-1, -1), at(0, 0)), wall);
  assert.equal(query.findOccluder(at(-1, -1), at(0, 0), { allowTargetInterior: true }), null);

  const touch = closestInteractionPoint(at(1, 1), wall, new THREE.Vector3());
  near(Math.hypot(1 - touch.x, 1 - touch.z), Math.SQRT2 - 0.2);

  const supports = createSpatialQuery({ supports: () => [wall] });
  near(supports.getSupportHeight(at(0, 0, 2)), 2);
  assert.equal(supports.getSupportHeight(at(1, 1, 2)), 0);
  assert.equal(coversXZ({ x: 1, z: 1 }, wall), false);

  const ball = { x: 0.2, y: 1, z: 0.2 };
  const normal = resolveSphere(ball, 0.2, wall);
  near(normal.x, Math.SQRT1_2);
  near(normal.z, Math.SQRT1_2);
  near(Math.hypot(ball.x, ball.z), 0.4);
  assert.equal(resolveSphere({ x: 1, y: 1, z: 1 }, 0.2, wall), null);
  const above = { x: 0, y: 2.1, z: 0 };
  assert.deepEqual(resolveSphere(above, 0.2, wall), { x: 0, y: 1, z: 0 });
  near(above.y, 2.2);
});

test('斜めに立てた厚みのない板も通り抜けられず、向こう側を遮る', () => {
  const sheet = colliderFromObject(mesh(new THREE.PlaneGeometry(2, 2), [0, 1, 0], Math.PI / 4));
  assert.equal(sheet.polygon.length, 4);
  const pos = { x: 0.1, z: 0.1 };
  assert.equal(resolveBoxXZ(pos, sheet, 0.3), true);
  near(Math.hypot(pos.x, pos.z), 0.305);
  const query = new ColliderQuery(() => [sheet]);
  assert.equal(query.findOccluder({ x: -1, y: 1, z: -1 }, { x: 1, y: 1, z: 1 }), sheet);
});

test('follow は回転・傾き・拡縮に合わせて形を変え、動かない間は計算し直さない', () => {
  const door = mesh(new THREE.BoxGeometry(2, 2, 0.2), [0, 1, 0]);
  const collider = colliderFromObject(door, { follow: true });
  assert.equal(collider.polygon, undefined);
  door.rotation.y = Math.PI / 4;
  assert.equal(collider.polygon.length, 4);
  assert.equal(collider.polygon, collider.polygon);
  assert.equal(overlapsBoxXZ({ x: 0.6, z: 0.6 }, collider, 0.3), false);
  door.rotation.set(Math.PI / 2, 0, 0);
  near(collider.maxZ, 1);
  near(collider.topY, 1.1);

  const ball = mesh(new THREE.SphereGeometry(0.5, 32, 24), [0, 0.5, 0]);
  const rolling = colliderFromObject(ball, { follow: true });
  ball.rotation.set(0.7, 0.2, 1.1);
  assert.equal(rolling.round, true);
  near(rolling.maxX, 0.5, 0.01);
  near(rolling.topY, 1, 0.02);
});

test('複製をまとめた物は、全体を囲む形になる', () => {
  const many = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), undefined, 2);
  many.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-2, 0.5, 0));
  many.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2, 0.5, 0));
  const { minX, maxX, topY } = colliderFromObject(many);
  assert.deepEqual([minX, maxX, topY], [-2.5, 2.5, 1]);
});

test('凸包は、誤差で重なった点と辺の途中の点を含まない', () => {
  const noise = (n) => n + Math.sin(n * 99) * 1e-12;
  const points = [[0, 0], [2, 0], [2, 1], [0, 1], [1, 0], [2, 0.5]].flatMap(([x, z]) => [[x, z], [noise(x), noise(z)]]);
  assert.equal(convexHull(points, 1e-4).length, 4);
});

test('高さ0より下の天井も、下を通れる物として扱う', () => {
  near(colliderFromObject(mesh(new THREE.BoxGeometry(4, 0.2, 4), [0, -1, 0])).minY, -1.1, 1e-6);
});
