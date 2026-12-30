import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createPluginHost } from '../src/plugins.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { ObjectView } from '../src/world/entity/object-view.js';
import { Holdable } from '../src/plugins/objects/holdable.js';

const FRAME = 1 / 60;
const near = (actual, expected, margin, message) => assert.ok(Math.abs(actual - expected) <= margin, `${message}: ${actual}（期待 ${expected} ± ${margin}）`);

function setup(object, position) {
  const host = createPluginHost();
  const group = new THREE.Group();
  const scene = new THREE.Scene();
  const entities = createEntityService({ ...host, scene, player: () => ({ group }) });
  const view = new ObjectView(object);
  entities.place('object', object, { position, view });
  // 描画は60回/秒。simulation:tick は実際のブラウザーと同じく、描画より間隔が長く、ばらつく
  let time = 0, ticked = 0, next = 0.04, count = 0;
  const frame = () => {
    time += FRAME;
    if (time >= next) {
      host.hooks.emit('simulation:tick', next - ticked, { interrupted: false });
      ticked = next;
      next += ++count % 2 ? 0.034 : 0.047;
    }
    host.hooks.emit('frame', FRAME);
  };
  return { entities, group, view, frame, hooks: host.hooks };
}

class Slider extends EntityObject {
  awake() { return true; }
  tick(dt) { this.position = { x: this.position.x + 6 * dt, y: 0, z: 0 }; }
}

test('動く物は、描画のたびに同じ量だけ進み、計算の間隔のばらつきで止まったり速くなったりしない', () => {
  const { view, frame } = setup(new Slider(), { x: 0, y: 0, z: 0 });
  for (let i = 0; i < 60; i++) frame(); // 2つの時計のずれが収まるまで
  const from = view.position.x;
  for (let i = 0; i < 120; i++) {
    const before = view.position.x;
    frame();
    near(view.position.x - before, 6 * FRAME, 1e-6, `${i}フレーム目の移動量`);
  }
  near(view.position.x - from, 12, 1e-6, '2秒間の移動量');
});

test('長い中断の後に、止まっていた時間の分をまとめて進めない', () => {
  const { view, frame, hooks } = setup(new Slider(), { x: 0, y: 0, z: 0 });
  for (let i = 0; i < 10; i++) frame();
  const before = view.position.x;
  hooks.emit('simulation:tick', 0, { interrupted: true });
  frame();
  near(view.position.x - before, 6 * FRAME, 1e-6, '再開直後の移動量');
});

class Mug extends EntityObject { components = { holdable: new Holdable({ throwSpeed: 6 }) }; }

test('投げた物は、手にあった位置から途切れずに動き出す', async () => {
  const mug = new Mug();
  const { entities, group, view, frame } = setup(mug, { x: 0, y: 1, z: 0.65 });
  const act = async (name) => {
    const done = entities.perform(mug, name);
    for (let i = 0; i < 6; i++) frame();
    assert.equal((await done).ok, true);
  };
  await act('pickUp');
  const throwing = entities.perform(mug, 'throw');
  let step = 0;
  for (let i = 0; i < 6; i++) {
    const before = view.position.clone();
    group.position.x += 0.05; // 手が動いている間に離す
    frame();
    step = Math.max(step, view.position.distanceTo(before));
  }
  assert.equal((await throwing).ok, true);
  assert.ok(step < 0.08, `1フレームの最大の移動量 ${step} m`);
});

test('turn を指定した物は、持っている間だけ傾き、置くと元の向きに戻る', async () => {
  class Key extends EntityObject { components = { holdable: new Holdable({ turn: [0.2, 0, Math.PI] }) }; }
  const key = new Key();
  const { entities, view, frame } = setup(key, { x: 0, y: 1, z: 0.65 });
  const act = async (name) => {
    const done = entities.perform(key, name);
    for (let i = 0; i < 12; i++) frame();
    assert.equal((await done).ok, true);
  };
  await act('pickUp');
  near(view.rotation.x, 0.2, 1e-9, '前への傾き');
  near(view.rotation.z, Math.PI, 1e-9, '上下の向き');
  await act('putDown');
  near(view.rotation.x, 0, 1e-9, '置いた後の傾き');
  near(view.rotation.z, 0, 1e-9, '置いた後の上下の向き');
  assert.throws(() => key.follow({ player: 'a', point: 'rightHand' }, { turn: [0, 1] }), /turn/);
});
