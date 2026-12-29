import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCreatorApi } from '../src/creator-api.js';
import { createHooks, createRegistries } from '../src/plugins.js';
import { positionOf } from '../src/interaction/interaction-reach.js';
import { facingOf } from '../src/world/examine.js';

function setup() {
  const scene = new THREE.Scene();
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  const player = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.02, 30);
  const api = createCreatorApi({ scene, hooks, registries, camera, avatar: () => player });
  const actions = () => [...registries.of('interactable').values()].flatMap((entry) => entry.action());
  const shown = () => scene.children.find((node) => node.name === 'examined-object');
  return { scene, hooks, player, camera, api, actions, shown };
}

test('操作した物を目の前へ持ち上げ、もう一度の操作で戻す', () => {
  const { hooks, camera, api, actions, shown } = setup();
  let runs = 0;
  const key = api.addBox({ size: [0.2, 0.02, 0.1], position: [0, 1, -1], interact: { verb: '取る', examine: true, run: () => runs++ } });
  actions()[0].run();
  assert.equal(key.visible, false);
  assert.equal(actions()[0].verb, '戻す');
  for (let i = 0; i < 120; i++) hooks.emit('frame', 1 / 60);
  // 寝かせた物の上の面が、目の正面を向く
  const top = new THREE.Vector3(0, 1, 0).applyQuaternion(shown().quaternion);
  assert.ok(top.dot(camera.getWorldDirection(new THREE.Vector3())) < -0.99);
  assert.ok(shown().position.distanceTo(camera.position) < 0.6);
  actions()[0].run();
  assert.equal(key.visible, true);
  assert.equal(shown(), undefined);
  assert.equal(runs, 1);
});

test('離れたときと、物を消したときに戻す', () => {
  const { hooks, player, api, actions, shown } = setup();
  const box = api.addBox({ interact: { examine: true } });
  actions()[0].run();
  player.position.x = 3;
  hooks.emit('frame', 0.016);
  assert.equal(box.visible, true);
  actions()[0].run();
  assert.ok(shown());
  box.dispose();
  assert.equal(shown(), undefined);
});

test('平たい物は広い面を、それ以外は正面を斜めに向ける', () => {
  const front = (size) => new THREE.Vector3(0, 0, 1).applyQuaternion(facingOf(new THREE.Vector3(...size)).invert()).toArray().map(Math.round).map((v) => v + 0);
  const cube = new THREE.Vector3(0, 0, 1).applyQuaternion(facingOf(new THREE.Vector3(1, 1, 1)));
  assert.ok(cube.z > 0.7 && cube.z < 0.95);
  assert.deepEqual(front([1, 1.4, 0]), [0, 0, 1]);
  assert.deepEqual(front([1, 0.01, 1]), [0, 1, 0]);
  assert.deepEqual(front([0.01, 1, 1]), [1, 0, 0]);
});

test('グループの中の物も、世界の位置を操作の対象にする', () => {
  const { scene, api, actions } = setup();
  const desk = new THREE.Group();
  desk.position.set(-27, 5, -52);
  const letter = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.6, 0.01));
  letter.position.set(0, 0.3, 0);
  desk.add(letter);
  scene.add(desk);
  api.addInteractable(letter, { verb: '読む', examine: true });
  assert.deepEqual(positionOf(actions()[0].target, new THREE.Vector3()).toArray(), [-27, 5.3, -52]);
});
