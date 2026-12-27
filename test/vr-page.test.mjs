import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createTrackedHands, setTrackedHands, trackedHandAt } from '../src/avatar/pose.js';
import { createPageFrames } from '../src/xr/page-frames.js';
import { createVrHands } from '../src/xr/hands.js';
import { parseGradient, splitList } from '../src/ui/css-image.js';

const box = { left: 10, top: 20, width: 100, height: 50 };

test('CSSのグラデーションを、Canvasの線と色の位置に直す', () => {
  assert.deepEqual(splitList("url(a.png), linear-gradient(rgb(0, 0, 0), red)"), ["url(a.png)", "linear-gradient(rgb(0, 0, 0), red)"]);
  const down = parseGradient('linear-gradient(rgb(1, 2, 3), rgba(4, 5, 6, 0.5))', box);
  assert.deepEqual(down.line.map(Math.round), [60, 20, 60, 70]);
  assert.deepEqual(down.stops, [[0, 'rgb(1, 2, 3)'], [1, 'rgba(4, 5, 6, 0.5)']]);
  const right = parseGradient('linear-gradient(to right, red 25px, blue, lime 75px)', box);
  assert.deepEqual(right.line.map(Math.round), [10, 45, 110, 45]);
  assert.deepEqual(right.stops, [[0.25, 'red'], [0.5, 'blue'], [0.75, 'lime']]);
  // 円形のメニューの扇形と、中央を抜くマスク
  const fan = parseGradient('conic-gradient(from -45deg, rgba(37, 99, 235, 0.6) 0deg, rgba(37, 99, 235, 0.6) 90deg, rgba(0, 0, 0, 0) 90deg)', box);
  assert.equal(fan.from, -Math.PI / 4);
  assert.deepEqual(fan.stops.map(([at]) => at), [0, 0.25, 0.25]);
  const hole = parseGradient('radial-gradient(circle, rgba(0, 0, 0, 0) 20px, rgb(0, 0, 0) 21px)', { left: 0, top: 0, width: 60, height: 80 }, 1);
  assert.deepEqual([hole.center, hole.radius, hole.stops[0][0]], [[30, 40], 50, 0.4]);
  assert.equal(parseGradient('url("a.png")', box), null);
});

test('VRの間はrequestAnimationFrameをヘッドセットのフレームで呼び、終えるとブラウザーに戻す', () => {
  const native = [], calls = [];
  const target = { requestAnimationFrame: (fn) => native.push(fn), cancelAnimationFrame: () => {} };
  const { requestAnimationFrame } = target;
  const frames = createPageFrames(target);
  frames.start();
  target.requestAnimationFrame((time) => {
    calls.push(['a', time]);
    target.requestAnimationFrame(() => calls.push(['next']));
  });
  target.cancelAnimationFrame(target.requestAnimationFrame(() => calls.push(['cancelled'])));
  frames.run(5);
  assert.deepEqual(calls, [['a', 5]]);
  assert.equal(native.length, 0);
  frames.stop();
  assert.equal(target.requestAnimationFrame, requestAnimationFrame);
  assert.equal(native.length, 1);
});

test('コントローラーの位置と向きを、体を基準にした手と、世界を基準にした指す向きに直す', () => {
  const rig = new THREE.Group();
  rig.position.set(3, 0, -2);
  rig.rotation.y = Math.PI; // 体は +Z、カメラと rig は -Z を向く
  rig.updateMatrixWorld();
  const group = new THREE.Group();
  group.position.copy(rig.position);
  const player = { group, avatar: { height: 1.6 }, trackedHands: createTrackedHands(), handDirection: null };
  const right = new THREE.Matrix4().makeTranslation(0.2, 1.2, -0.4).toArray();
  const vr = { pose: (side) => (side === 'right' ? right : null), isPresenting: () => true };
  const hands = createVrHands({ vr, rig, player });
  hands.update();
  assert.ok(player.handDirection.distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-9);
  const { right: hand, left } = player.trackedHands;
  assert.deepEqual([hand.targetWeight, left.targetWeight], [1, 0]);
  // 右手は体の右（-X）、前（+Z）に来る。手首は握っている所より手前
  const expected = trackedHandAt({ x: -0.2, y: 1.2, z: 0.33 }, 1.6);
  for (const [axis, key] of [['x', 'targetX'], ['y', 'targetY'], ['z', 'targetZ']]) assert.ok(Math.abs(hand[key] - expected[axis]) < 1e-6, axis);
  // 手を下げて前へ向けると、手のひらは左（+X）を向く
  assert.ok(new THREE.Vector3(...hands.pose().right.palm).distanceTo(new THREE.Vector3(1, 0, 0)) < 1e-6);
  hands.clear();
  assert.equal(player.handDirection, null);
  assert.equal(player.trackedHands.right.targetWeight, 0);
  setTrackedHands(player.trackedHands, null);
});

test('狙いの位置は、画面の座標でもコントローラーの光線でも同じ物に当たる', async () => {
  const { aimRay, pointerAt } = await import('../src/input/pointer-aim.js');
  const camera = new THREE.PerspectiveCamera(60, 2, 0.1, 100);
  camera.updateMatrixWorld();
  const target = { getBoundingClientRect: () => ({ left: 10, top: 20, width: 200, height: 100 }) };
  const at = pointerAt({ target, clientX: 110, clientY: 45 });
  assert.deepEqual(at, { x: 0, y: 0.5 });
  const raycaster = new THREE.Raycaster();
  assert.ok(aimRay(raycaster, at, camera).ray.direction.y > 0.2);
  const ray = { origin: new THREE.Vector3(1, 1, 0), direction: new THREE.Vector3(0, 0, -1) };
  aimRay(raycaster, pointerAt({ ray }), camera);
  assert.deepEqual(raycaster.ray.origin.toArray(), [1, 1, 0]);
  assert.equal(raycaster.camera, camera);
  assert.equal(pointerAt({ target: null }), null);
});
