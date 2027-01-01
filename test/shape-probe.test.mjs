import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { measureSeatShape } from '../src/player/seat-edge.js';
import { attachToWall, measureSeat } from '../src/world/shape-probe.js';

const material = new THREE.MeshBasicMaterial();
const box = (w, h, d, x, y, z) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
};
const near = (actual, expected, limit = 1e-6) => assert.ok(Math.abs(actual - expected) < limit, `${actual} ≠ ${expected}`);
const nearYaw = (actual, expected) => near(Math.cos(actual - expected), 1);

test('背もたれの反対側を向き、座面の高さは背もたれの上面を含めない', () => {
  for (const turn of [0, 0.7, 2.5, -1.9]) {
    const chair = new THREE.Group();
    chair.add(box(0.5, 0.06, 0.5, 0, 0.47, 0), box(0.04, 0.6, 0.5, -0.24, 0.8, 0));
    chair.position.set(3, 0.2, -4);
    chair.rotation.y = turn;
    const seat = measureSeat(chair);
    near(seat.seatY, 0.7);
    nearYaw(seat.faceYaw, turn + Math.PI / 2);
    near(seat.x, 3);
    near(seat.wz, -4);
  }
});

test('肘掛けのある側を避け、背もたれも肘掛けもなければ正面を向く', () => {
  const sofa = new THREE.Group();
  sofa.add(box(0.8, 0.4, 0.7, 0, 0.2, 0), box(0.8, 0.5, 0.1, 0, 0.65, 0.3),
    box(0.1, 0.25, 0.7, 0.4, 0.52, 0), box(0.1, 0.25, 0.7, -0.4, 0.52, 0));
  nearYaw(measureSeat(sofa).faceYaw, Math.PI);
  const stool = new THREE.Group();
  stool.add(box(0.4, 0.44, 0.4, 0, 0.22, 0));
  near(measureSeat(stool).faceYaw, 0);
  assert.equal(measureSeat(new THREE.Group()), undefined);
});

test('屋根と、すのこの隙間を座面と取り違えない', () => {
  const bench = new THREE.Group();
  for (let i = -2; i <= 2; i++) bench.add(box(1.8, 0.04, 0.08, 0, 0.5, i * 0.12 + 0.06));
  bench.add(box(1.8, 0.04, 0.6, 0, 0.1, 0), box(2, 0.1, 1.5, 0, 2.5, 0));
  near(measureSeat(bench).seatY, 0.52);
});

function room() {
  const scene = new THREE.Scene();
  scene.add(box(6, 3, 0.2, 0, 1.5, -3), box(0.2, 3, 6, 3, 1.5, 0));
  return scene;
}
const sign = (x, y, z, yaw = 0) => {
  const plaque = box(0.8, 0.3, 0.04, x, y, z);
  plaque.rotation.y = yaw;
  return plaque;
};

test('近くの壁を探し、表面に沿わせて向きも合わせる', () => {
  const scene = room();
  const plaque = sign(2.6, 1.5, 0.5);
  scene.add(plaque);
  assert.deepEqual(attachToWall(plaque), []);
  near(plaque.position.x, 2.9 - 0.004 - 0.02);
  near(plaque.position.z, 0.5);
  nearYaw(plaque.rotation.y, -Math.PI / 2);
});

test('壁に埋まった位置でも表面へ出し、壁の帯より手前に置く', () => {
  const scene = room();
  const plain = sign(-1, 1.5, -2.95), banded = sign(1, 1.5, -2.95);
  scene.add(plain, banded, box(1, 0.05, 0.06, 1, 1.42, -2.88));
  assert.deepEqual(attachToWall([plain, banded], { keepYaw: true }), []);
  near(plain.position.z, -2.9 + 0.004 + 0.02);
  near(banded.position.z, -2.85 + 0.004 + 0.02);
});

test('回転・移動した親の中でも表面に付き、壁がなければ動かさずに返す', () => {
  const scene = new THREE.Scene();
  const parent = new THREE.Group();
  parent.position.set(10, 0, 5);
  parent.rotation.y = 1.1;
  parent.visible = false; // 組み立て中の部屋
  const plaque = sign(0, 1.5, -2.6);
  parent.add(...room().children, plaque);
  scene.add(parent);
  attachToWall(plaque);
  near(plaque.position.z, -2.9 + 0.024, 1e-5);
  near(plaque.position.x, 0, 1e-5);
  nearYaw(plaque.rotation.y, 0);
  const alone = sign(0, 1, 0);
  new THREE.Scene().add(alone);
  assert.deepEqual(attachToWall(alone), [alone]);
  assert.deepEqual(alone.position.toArray(), [0, 1, 0]);
});

test('座面の前端を測るとき、すのこの隙間で止まらない', () => {
  const scene = new THREE.Scene();
  const actor = new THREE.Group();
  scene.add(actor);
  for (let i = 0; i < 4; i++) scene.add(box(1.8, 0.04, 0.13, 0, 0.52, -0.216 + i * 0.144));
  scene.updateMatrixWorld(true);
  const edge = measureSeatShape({ x: 0, wz: 0, seatY: 0.54, faceYaw: 0 }, actor).edge;
  assert.ok(Math.abs(edge - 0.281) < 0.03, `${edge}`);
});

test('heightOnly では、向きを調べずに同じ座面の高さを返す', () => {
  const chair = new THREE.Group();
  chair.add(box(1, 0.1, 0.5, 0, 0.4, 0), box(1, 0.5, 0.1, 0, 0.7, -0.25));
  const { x, wz, seatY } = measureSeat(chair);
  assert.deepEqual(measureSeat(chair, { heightOnly: true }), { x, wz, seatY });
});
