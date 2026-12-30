// 書き忘れや座標の思い違いがあっても、作品が黙って壊れないこと
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { ObjectView } from '../src/world/entity/object-view.js';
import { findFloating } from '../src/world/floating-check.js';
import { findOverlaps } from '../src/world/overlap-check.js';
import { findBuried } from '../src/world/standing-check.js';
import { createScreen } from './support/entity-room.mjs';

const cube = (size, position, material = {}) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial(material));
  mesh.position.set(...position);
  return mesh;
};
class Lid extends EntityObject {
  static state = { open: false };
  static actions = { toggle: { label: '開ける' } };
  toggle() { this.state.open = !this.state.open; }
}
class LidView extends ObjectView {
  constructor(lid, at = [0, 0, 0]) {
    super(lid);
    this.updates = 0;
    this.lid = cube([0.2, 0.2, 0.2], at);
    this.add(this.lid);
    this.button(this.lid, 'toggle');
  }
}

test('animating() を書いていない見た目も、動き終わるまで更新し、終われば止まる', async () => {
  class Sliding extends LidView {
    update(dt) {
      this.updates++;
      this.lid.position.y = THREE.MathUtils.clamp(this.lid.position.y + (this.object.state.open ? dt : -dt), 0, 0.5);
    }
  }
  const lid = new Lid(), view = new Sliding(lid);
  const screen = createScreen((place) => place('lid', lid, { view }));
  screen.frame(); screen.frame();
  screen.service.perform('lid', 'toggle');
  screen.tick();
  for (let i = 0; i < 60; i++) screen.frame();
  assert.equal(view.lid.position.y, 0.5);
  const { updates } = view;
  for (let i = 0; i < 10; i++) screen.frame();
  assert.equal(view.updates, updates);
});

test('animating() を書いた見た目は、書いたとおりに止まる', () => {
  class Still extends LidView {
    update() { this.updates++; this.lid.position.y += 0.1; }
    animating() { return false; }
  }
  const lid = new Lid(), view = new Still(lid), screen = createScreen((place) => place('lid', lid, { view }));
  for (let i = 0; i < 5; i++) screen.frame();
  assert.equal(view.updates, 1);
});

test('物の位置から離れた部品も、部品の近くに立てば操作できる', async () => {
  const lid = new Lid();
  const screen = createScreen((place) => place('lid', lid, { view: new LidView(lid, [6, 1, 0]) }));
  const perform = async (x) => {
    screen.group.position.set(x, 0, 0);
    const result = screen.service.perform('lid', 'toggle');
    screen.tick();
    return (await result).ok;
  };
  assert.equal(await perform(6.5), true);
  assert.equal(await perform(20), false);
  screen.group.position.set(6.5, 0, 0);
  const [action] = screen.registries.of('interactable').get('entities').action();
  assert.deepEqual([action.target.x, action.target.y], [6, 1]);
});

test('壁や箱の中に全体が入った物を報告し、少しでも出ていれば報告しない', () => {
  const scene = new THREE.Scene(), wall = cube([4, 3, 0.2], [0, 1.5, 0]);
  const view = new LidView({});
  view.name = 'switch';
  view.lid.scale.setScalar(0.5);
  view.position.set(0, 1.5, 0);
  scene.add(wall, view);
  assert.deepEqual(findBuried(scene).map(({ kind, what }) => [kind, what[0]]), [['buried', 'switch']]);
  view.position.z = 0.08;
  assert.deepEqual(findBuried(scene), []);
  view.position.z = 0;
  wall.userData = { panel: { width: 4, height: 3, depth: 0.2 }, openings: [{ left: 1.5, right: 2.5, bottom: 0, top: 3 }] };
  assert.deepEqual(findBuried(scene), [], '開口部の中にある物は見える');
});

test('台に埋まったボタンと、壁の中の絵を報告する', () => {
  const scene = new THREE.Scene(), view = new LidView({}, [0, 0.5, 0]);
  view.name = 'desk';
  view.add(cube([1, 1, 1], [0, 0.5, 0]));
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
  picture.name = '地図';
  picture.position.set(5, 1, 0);
  const wall = new THREE.Group().add(cube([4, 3, 0.2], [5, 1.5, 0]), picture);
  scene.add(view, wall);
  assert.deepEqual(findBuried(scene).map(({ what }) => what[0]).sort(), ['desk/押す部品', '地図'].sort());
});

test('隠している区域の地面に載った物は、浮いた物として報告しない', () => {
  const scene = new THREE.Scene(), ground = cube([10, 0.2, 10], [50, -0.1, 0]);
  scene.add(cube([20, 0.2, 20], [0, -0.1, 0]), ground, cube([1, 1, 1], [50, 0.5, 0]));
  ground.visible = false;
  assert.deepEqual(findFloating(scene), []);
  scene.add(cube([1, 1, 1], [50, 5, 0]));
  assert.equal(findFloating(scene).length, 1);
});

test('裏だけが壁を向いた札は報告せず、表も裏も隠れた札は報告する', () => {
  const scene = new THREE.Scene(), card = new THREE.Group();
  const face = (z, yaw) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
    mesh.position.z = z;
    mesh.rotation.y = yaw;
    return mesh;
  };
  card.add(face(0.01, 0), face(-0.01, Math.PI));
  card.position.set(0, 1, 0.2);
  scene.add(cube([4, 3, 0.2], [0, 1.5, 0]), card);
  assert.deepEqual(findOverlaps(scene), []);
  scene.add(cube([1, 1, 0.1], [0, 1, 0.4]));
  assert.equal(findOverlaps(scene).length, 2);
});
