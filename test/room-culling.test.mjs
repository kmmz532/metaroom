import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createRoomCulling, registerRoom } from '../src/world/room-culling.js';

const mesh = (size, at, parent) => {
  const made = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial());
  made.position.set(...at);
  parent.add(made);
  return made;
};
// 内側が 6 × 6 m の部屋を、東へ 6.2 m おきに count 個並べる。隣との壁の中央に、幅 1 m の出入口がある
function row(count) {
  const scene = new THREE.Scene(), items = [], walls = [];
  const wall = (x, openings) => {
    const made = mesh([6.4, 3, 0.2], [x, 0, 0], scene); // addWall と同じく、長さの軸は x、原点は下端
    made.geometry.translate(0, 1.5, 0);
    made.rotation.y = -Math.PI / 2;
    made.userData = { panel: { width: 6.4, height: 3, depth: 0.2 }, openings };
    walls.push(made);
    return made;
  };
  const door = [{ left: 2.7, right: 3.7, bottom: 0, top: 2.1 }];
  let west = wall(-3.1, []);
  for (let k = 0; k < count; k++) {
    const x = k * 6.2, east = wall(x + 3.1, k < count - 1 ? door : []);
    registerRoom({ position: [x, 0, 0], size: [6, 6], height: 3, thickness: 0.2, parent: scene, faces: {
      floor: mesh([6.4, 0.2, 6.4], [x, -0.1, 0], scene), ceiling: mesh([6.4, 0.2, 6.4], [x, 3.1, 0], scene),
      north: mesh([6.4, 3, 0.2], [x, 1.5, -3.1], scene), south: mesh([6.4, 3, 0.2], [x, 1.5, 3.1], scene), east, west
    } });
    items.push(mesh([0.4, 0.4, 0.4], [x, 1, 2], scene));
    west = east;
  }
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100), culling = createRoomCulling({ root: scene });
  // 描画と同じ順にフックを呼び、描かれる物の番号を返す
  const draw = (at, target, during = () => {}) => {
    camera.position.set(...at);
    camera.lookAt(...target);
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    scene.onBeforeRender(null, scene, camera, null);
    const seen = items.map((item, k) => (item.layers.mask ? k : -1)).filter((k) => k >= 0);
    during();
    scene.onAfterRender(null, scene, camera);
    return seen;
  };
  return { scene, items, walls, culling, camera, draw };
}

test('出入口から見通せる部屋だけを描き、描画の後は元に戻す', () => {
  const { items, walls, draw } = row(3);
  assert.deepEqual(draw([0, 1.5, 0], [10, 1.5, 0]), [0, 1, 2], '並んだ出入口は、奥まで見通せる');
  assert.deepEqual(draw([0, 1.5, 0], [-10, 1.5, 0]), [0], '出入口に背を向けると、今の部屋だけ');
  assert.deepEqual(draw([2.5, 1.5, 2.5], [4, 1.5, -1]), [0, 1], '斜めからは、奥の出入口が見えない');
  assert.ok(items.every(({ layers }) => layers.mask === 1));
  assert.ok(walls.every(({ layers }) => layers.mask === 1));
});

test('部屋の外からは何も外さず、隠れた壁の先は描く', () => {
  const { walls, draw } = row(2);
  assert.deepEqual(draw([0, 10, 0], [0, 0, 0.1]), [0, 1]);
  assert.deepEqual(draw([0, 1.5, -2.8], [3, 1.5, -2.8]), [0], '出入口が画面の外にある');
  walls[1].layers.mask = 0; // カメラのために隠した壁
  assert.deepEqual(draw([0, 1.5, -2.8], [3, 1.5, -2.8]), [0, 1]);
  walls[1].layers.mask = 1;
});

test('部屋をまたぐ物は常に描き、動いた物は移った先の部屋で判断する', () => {
  const { items, draw } = row(2), away = [[0, 1.5, 0], [-10, 1.5, 0]];
  assert.deepEqual(draw(...away), [0]);
  items[1].position.x = 3.1;
  assert.deepEqual(draw(...away), [0, 1]);
  items[1].position.x = 1;
  assert.deepEqual(draw(...away), [0, 1]);
  items[1].position.x = 6.2;
  for (let k = 0; k < 8; k++) draw(...away); // 見える所から移った物は、数回の描画に分けて調べる
  assert.deepEqual(draw(...away), [0]);
});

test('鏡などで描画が入れ子になっても、それぞれのカメラで判断し、元に戻す', () => {
  const { scene, items, draw } = row(2);
  const mirror = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  mirror.position.set(6.2, 1.5, 0);
  mirror.lookAt(20, 1.5, 0);
  mirror.updateMatrixWorld();
  let inner = null, back = null;
  draw([0, 1.5, 0], [-10, 1.5, 0], () => {
    scene.onBeforeRender(null, scene, mirror, null);
    inner = items.map(({ layers }) => layers.mask);
    scene.onAfterRender(null, scene, mirror);
    back = items.map(({ layers }) => layers.mask);
  });
  assert.deepEqual(inner, [0, 1]);
  assert.deepEqual(back, [1, 0]);
  assert.deepEqual(items.map(({ layers }) => layers.mask), [1, 1]);
});

test('描画が途切れても次のフレームで戻し、外すと元のフックに戻る', () => {
  const { scene, items, camera, culling, draw } = row(2);
  draw([0, 1.5, 0], [-10, 1.5, 0]);
  scene.onBeforeRender(null, scene, camera, null);
  assert.equal(items[1].layers.mask, 0);
  culling.settle();
  assert.equal(items[1].layers.mask, 1);
  culling.dispose();
  scene.onBeforeRender(null, scene, camera, null);
  assert.equal(items[1].layers.mask, 1);
});

test('床の開いた部屋でも、横に並ぶ部屋とは、出入口だけでつながる', () => {
  const { scene, draw } = row(2);
  scene.children.find(({ position }) => position.x === 0 && position.y === -0.1).visible = false;
  assert.deepEqual(draw([0, 1.5, 0], [-10, 1.5, 0]), [0]);
});
