import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyIgnores, findOverlaps } from '../src/world/overlap-check.js';

const found = [{ kind: 'face', at: [1, 2, 3] }, { kind: 'sign', at: [5, 2, 3] }];

test('意図した重なりだけを除き、該当のない除外を報告する', () => {
  const near = { room: 'a', at: [1.1, 2, 3], reason: '重ねた飾り' };
  const stale = { room: 'a', at: [9, 9, 9], reason: '以前の飾り' };
  const other = { room: 'b', at: [5, 2, 3], reason: '別の部屋' };
  const result = applyIgnores('a', found, [near, stale, other]);
  assert.deepEqual(result.issues, [found[1]]);
  assert.equal(result.ignored, 1);
  assert.deepEqual(result.unused, [stale]);
});

test('範囲と種類で除外を指定できる', () => {
  const area = { room: 'a', kind: 'sign', min: [0, 0, 0], max: [6, 6, 6], reason: '回転するリール' };
  assert.deepEqual(applyIgnores('a', found, [area]).issues, [found[0]]);
  assert.throws(() => applyIgnores('a', found, [{ room: 'a', min: [0, 0, 0], reason: '範囲の不足' }]));
});

test('理由のない除外は受け付けない', () => {
  assert.throws(() => applyIgnores('a', found, [{ room: 'a', at: [1, 2, 3] }]));
});

const mesh = (geometry, color, position = [0, 0, 0]) => {
  const object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color }));
  object.position.set(...position);
  return object;
};
const check = (...objects) => findOverlaps(new THREE.Group().add(...objects));

test('壁と同じ面に置いた看板を見つけ、離した看板と背中合わせの面は報告しない', () => {
  const wall = () => mesh(new THREE.BoxGeometry(4, 3, 0.2), 'gray', [0, 1.5, 0]);
  const [issue] = check(wall(), mesh(new THREE.PlaneGeometry(2, 0.5), 'green', [0, 2, 0.1]));
  assert.deepEqual([issue.kind, issue.at, issue.size], ['face', [0, 2, 0.1], 1]);
  assert.deepEqual(check(wall(), mesh(new THREE.PlaneGeometry(2, 0.5), 'green', [0, 2, 0.105])), []);
  assert.deepEqual(check(wall(), mesh(new THREE.BoxGeometry(4, 3, 0.2), 'red', [0, 1.5, 0.2])), []);
});

test('まとめた形と、斜めの面の重なりも見つける', () => {
  const merged = mergeGeometries([new THREE.BoxGeometry(1, 0.1, 1), new THREE.BoxGeometry(1, 0.1, 1).translate(3, 0, 0)]);
  const shape = new THREE.Shape([[-1, -1], [1, -1], [0, 1]].map((point) => new THREE.Vector2(...point)));
  const carpet = mesh(new THREE.ShapeGeometry(shape), 'red', [3, 0.05, 0]);
  carpet.rotation.x = -Math.PI / 2;
  assert.equal(check(mesh(merged, 'tan'), carpet).length, 1);
  const tilted = [mesh(new THREE.PlaneGeometry(1, 1), 'red'), mesh(new THREE.PlaneGeometry(1, 1), 'blue')];
  for (const object of tilted) object.rotation.set(0.4, 0.7, 0);
  assert.equal(check(...tilted)[0].size, 1);
});

test('床板などが密着して隠している面は報告しない', () => {
  const parts = () => [mesh(new THREE.BoxGeometry(1, 1, 1), 'tan'), mesh(new THREE.BoxGeometry(0.4, 1, 0.4), 'red')];
  const board = mergeGeometries([new THREE.BoxGeometry(2, 0.1, 2), new THREE.BoxGeometry(1, 0.1, 1).translate(5, 0, 0)]);
  assert.equal(check(...parts()).length, 1);
  assert.deepEqual(check(...parts(), mesh(board, 'gray', [0, 0.55, 0])), []);
});

test('水平に置いた紙は、上にある物だけを遮る物とみなす', () => {
  const scene = new THREE.Scene();
  const paper = mesh(new THREE.PlaneGeometry(0.21, 0.297).rotateX(-Math.PI / 2), 0xffffff, [0, 0.754, 0]);
  paper.material.map = new THREE.Texture();
  scene.add(mesh(new THREE.BoxGeometry(1.4, 0.05, 0.7), 0x664422, [0, 0.725, 0]), paper);
  assert.deepEqual(findOverlaps(scene), [], '机の上の紙は読める');
  scene.add(mesh(new THREE.BoxGeometry(0.3, 0.2, 0.3), 0x222222, [0, 0.9, 0]));
  assert.deepEqual(findOverlaps(scene).map(({ kind }) => kind), ['sign']);
});

test('模様を繰り返す壁紙は、前に壁があっても看板とみなさない', () => {
  const board = (map) => {
    const plane = mesh(new THREE.PlaneGeometry(2, 1), 'white', [0, 1.5, 0]);
    plane.material.map = map;
    return plane;
  };
  const wall = () => mesh(new THREE.BoxGeometry(4, 3, 0.1), 'gray', [0, 1.5, 0.2]);
  assert.deepEqual(check(board(new THREE.Texture()), wall()).map(({ kind }) => kind), ['sign']);
  const paper = new THREE.Texture();
  paper.wrapS = paper.wrapT = THREE.RepeatWrapping;
  assert.deepEqual(check(board(paper), wall()), []);
});

test('小さな札が円柱に隠れたことも報告する', () => {
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.06), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
  tag.position.set(0, 1, 0.46);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.08, 32), new THREE.MeshStandardMaterial());
  rim.position.y = 1;
  const scene = new THREE.Group().add(tag, rim);
  assert.deepEqual(findOverlaps(scene).map(({ kind }) => kind), ['sign']);
  rim.position.y = 1.2;
  assert.deepEqual(findOverlaps(scene), []);
});

test('起伏のある地面は、囲む範囲に看板があっても、手前に重ならなければ報告しない', () => {
  const scene = new THREE.Scene();
  const ground = new THREE.PlaneGeometry(20, 20, 8, 8).rotateX(-Math.PI / 2);
  const { position } = ground.attributes;
  for (let i = 0; i < position.count; i++) if (position.getX(i) > 8) position.setY(i, 6);
  scene.add(new THREE.Mesh(ground, new THREE.MeshStandardMaterial()));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
  sign.position.set(-4, 2, 0);
  scene.add(sign);
  assert.deepEqual(findOverlaps(scene), []);
});

test('曲げた箱は、囲む範囲に看板があっても、手前に重ならなければ報告しない', () => {
  const box = new THREE.BoxGeometry(20, 0.5, 6, 10, 1, 1);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
  sign.position.set(6, -2, 0);
  const scene = new THREE.Scene().add(new THREE.Mesh(box, new THREE.MeshStandardMaterial()), sign);
  const { position } = box.attributes;
  for (let i = 0; i < position.count; i++) position.setY(i, position.getY(i) - (position.getX(i) + 10) * 0.4);
  box.computeVertexNormals();
  assert.deepEqual(findOverlaps(scene), []);
  sign.position.set(6, -6.4, 2.8);
  assert.deepEqual(findOverlaps(scene).map(({ kind }) => kind), ['sign']);
});

test('壁の中に隠れた面の重なりは報告せず、開口部にかかる重なりは報告する', () => {
  const wall = mesh(new THREE.ExtrudeGeometry(new THREE.Shape([[-3, 0], [3, 0], [3, 3], [-3, 3]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.2, bevelEnabled: false }), 0xffffff);
  wall.userData = { panel: { width: 6, height: 3, depth: 0.2 }, openings: [{ left: 0.5, right: 2, bottom: 0, top: 2.2 }] };
  // 部屋の側（-Z）から壁へ 5 mm 入れた、奥の面がそろう2つの部材
  const trims = (x) => [[0.03, 0xff0000], [0.05, 0x00ff00]].map(([depth, color]) => mesh(new THREE.BoxGeometry(0.6, 0.6, depth), color, [x, 1, 0.005 - depth / 2]));
  const back = (x) => findOverlaps(new THREE.Scene().add(wall.clone(), ...trims(x))).filter(({ at }) => at[2] > 0);
  assert.deepEqual(back(1.5), []);
  assert.equal(back(-1.7).length, 1);
});
