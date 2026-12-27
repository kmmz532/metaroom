import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCreatorApi } from '../src/creator-api.js';
import { createHooks, createRegistries } from '../src/plugins.js';
import { findOverlaps } from '../src/world/overlap-check.js';

// 質感の絵は描かない
const context = new Proxy({}, {
  get: (_, name) => (/ImageData$/.test(String(name)) ? (...size) => ({ data: new Uint8ClampedArray(size.at(-2) * size.at(-1) * 4) }) : () => ({ addColorStop() {} })),
  set: () => true
});
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => context }) };

function setup() {
  const scene = new THREE.Scene();
  const hooks = createHooks();
  const { objects } = createCreatorApi({ scene, hooks, registries: createRegistries(hooks) });
  const blocked = (x, z) => hooks.applyFilters('player:colliders', []).some((c) => c.topY === undefined && x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ);
  // 壁を z 方向に貫く光が、何にも当たらないか
  const open = (x, y) => new THREE.Raycaster(new THREE.Vector3(x, y, 5), new THREE.Vector3(0, 0, -1)).intersectObjects(scene.children, true).length === 0;
  return { scene, hooks, objects, blocked, open };
}

test('壁の出入口は通れ、窓は見えるが通れない', () => {
  const { objects, blocked, open } = setup();
  objects.addWall({ from: [-3, 0], to: [3, 0], openings: [{ at: -1.5, width: 1 }, { at: 1.5, width: 1, height: 1, bottom: 1 }] });
  assert.equal(blocked(-1.5, 0), false);
  assert.equal(blocked(1.5, 0), true);
  assert.equal(blocked(0, 0), true);
  assert.deepEqual([open(-1.5, 1), open(-1.5, 2.3), open(1.5, 1.5), open(1.5, 0.5), open(0, 1)], [true, false, true, false, false]);
});

test('床から離れた開口部は、人が通れる大きさなら下の壁の上面に乗って通れる', () => {
  const { objects, blocked, hooks } = setup();
  objects.addWall({ from: [-3, 0], to: [3, 0], height: 6, openings: [{ width: 2, height: 2.2, bottom: 3.6 }] });
  assert.deepEqual([blocked(0, 0), blocked(-2, 0), blocked(2, 0)], [false, true, true]);
  const sill = hooks.applyFilters('player:colliders', []).find((c) => c.topY !== undefined);
  assert.deepEqual([sill.minX, sill.maxX, sill.topY].map((v) => +v.toFixed(6)), [-1, 1, 3.6]);
});

test('壁は向きを問わず from から to へ立ち、消すと当たり判定も外れる', () => {
  const { objects, blocked, scene } = setup();
  const wall = objects.addWall({ from: [2, -3], to: [2, 3], openings: [{ at: 2, width: 1 }] });
  assert.deepEqual([blocked(2, 2), blocked(2, -2)], [false, true]);
  wall.dispose();
  assert.equal(blocked(2, -2), false);
  assert.equal(scene.children.length, 0);
});

test('壁の書き間違いは理由を示す', () => {
  const { objects } = setup();
  const wall = (openings) => () => objects.addWall({ from: [0, 0], to: [4, 0], openings });
  assert.throws(wall([{ at: 1.8, width: 1 }]), /はみ出しています/);
  assert.throws(wall([{ width: 1 }, { at: 0.5, width: 1 }]), /重なっています/);
  assert.throws(wall([{ x: 1 }]), /知らない項目 x/);
  assert.throws(() => objects.addRoom({ openings: { left: [] } }), /知らない向き left/);
});

test('部屋は内側の広さを保ち、面が重ならず、隣の部屋とつながる', () => {
  const { objects, blocked, scene } = setup();
  objects.addRoom({ size: [6, 4], openings: { north: [{ at: 1, width: 1 }], east: [{ width: 1 }] } });
  objects.addRoom({ size: [3, 4], position: [4.7, 0, 0], open: ['west'] });
  assert.deepEqual([blocked(2.95, 1.5), blocked(3.1, 1.5), blocked(3.1, 0)], [false, true, false]);
  assert.deepEqual([blocked(1, -2.1), blocked(-1, -2.1)], [false, true]);
  assert.deepEqual(findOverlaps(scene).filter(({ kind }) => kind === 'face'), []);
});

test('片側を開いた部屋でも、開口部の位置は部屋の中央から測る', () => {
  const { objects, blocked } = setup();
  objects.addRoom({ size: [6, 4], open: ['west'], openings: { north: [{ at: 2, width: 1 }] } });
  assert.deepEqual([blocked(1.55, -2.1), blocked(1.45, -2.1), blocked(2.45, -2.1), blocked(2.55, -2.1)], [false, true, false, true]);
});
