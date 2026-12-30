import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createHooks, createRegistries } from '../src/plugins.js';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { ObjectView } from '../src/world/entity/object-view.js';

class Keypad extends EntityObject {
  static state = { input: '', locked: false };
  static actions = {
    press: { label: '押す', accepts: Number.isInteger, when: (pad) => !pad.state.locked },
    lock: { label: '閉じる' }
  };
  press(_player, n) { this.state.input += n; }
  lock() { this.state.locked = true; }
}
const box = (x, z = 0) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.1), new THREE.MeshBasicMaterial());
  mesh.position.set(x, 0, z);
  return mesh;
};

function setup({ clear = () => true } = {}) {
  const hooks = createHooks(), registries = createRegistries(hooks), scene = new THREE.Scene(), notices = [];
  const group = new THREE.Group();
  group.position.set(0, 0, 1);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 1.4, 2);
  camera.updateMatrixWorld(true);
  const service = createEntityService({
    hooks, registries, scene, camera: () => camera, notify: (text) => notices.push(text),
    player: () => ({ group, interaction: { hasClearReach: clear } })
  });
  const pad = new Keypad(), view = new ObjectView(pad);
  const one = view.button(box(-0.3), 'press', 1, { label: '1' });
  const two = new THREE.Group().add(box(0.3));
  view.button(two, 'press', () => 2);
  view.add(one, two);
  const remove = service.place('pad', pad, { position: [0, 1.4, 0], view, label: '番号盤' });
  scene.updateMatrixWorld(true);
  const at = (x, y = 1.4, z = 0) => {
    const p = new THREE.Vector3(x, y, z).project(camera);
    return { x: p.x, y: p.y };
  };
  const event = ({ x, y }) => ({ clientX: (x + 1) * 50, clientY: (1 - y) * 50, target: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) } });
  const flush = () => new Promise((done) => setTimeout(done));
  return {
    hooks, registries, scene, group, notices, service, pad, view, one, two, remove, at,
    hover: (x) => hooks.applyFilters('input:hover', false, x === null ? null : at(x), group.position),
    async press(x) {
      const handled = hooks.applyFilters('input:primary-start', false, event(at(x)), group.position);
      hooks.emit('simulation:tick', 1 / 30);
      await flush();
      return handled;
    }
  };
}

test('狙った部品だけを押し、それぞれの値で操作を実行する', async () => {
  const s = setup();
  assert.equal(await s.press(-0.3), true);
  assert.equal(await s.press(0.3), true);
  assert.equal(await s.press(0), false, '部品のない所は、ほかの操作に渡す');
  assert.equal(s.pad.state.input, '12');
});

test('狙った部品を強調し、キーでの操作にも出す', async () => {
  const s = setup();
  const action = () => s.registries.of('interactable').get('entity-buttons').action();
  assert.equal(action(), null);
  assert.equal(s.hover(-0.3), 'press');
  assert.equal(s.one.children.length, 1);
  assert.deepEqual([action().verb, action().name], ['押す', '1']);
  action().run();
  s.hooks.emit('simulation:tick', 1 / 30);
  assert.equal(s.pad.state.input, '1');
  assert.equal(s.hover(0.3), 'press');
  assert.equal(s.one.children.length, 0);
  assert.equal(action().name, '番号盤');
  s.hover(null);
  assert.equal(s.two.children[0].children.length, 0);
  assert.equal(action(), null);
});

test('遠い部品は押せず、理由を知らせる。使えない間と遮られている間は何もしない', async () => {
  const s = setup();
  s.group.position.z = 3;
  assert.equal(s.hover(-0.3), 'aim');
  assert.equal(await s.press(-0.3), true);
  assert.deepEqual(s.notices, ['object.too-far']);
  s.group.position.z = 1;
  s.service.perform('pad', 'lock');
  s.hooks.emit('simulation:tick', 1 / 30);
  assert.equal(await s.press(-0.3), false);
  assert.equal(s.pad.state.input, '');
  const hidden = setup({ clear: () => false });
  assert.equal(await hidden.press(-0.3), false);
  assert.equal(hidden.pad.state.input, '');
});

test('手前にある同じ物の別の部分は、部品を隠す', async () => {
  const s = setup();
  const cover = box(-0.3, 0.2);
  s.view.add(cover);
  s.scene.updateMatrixWorld(true);
  assert.equal(await s.press(-0.3), false);
  cover.visible = false;
  assert.equal(await s.press(-0.3), true);
});

test('狙っている間に取り除いても、操作と強調が残らない', () => {
  const s = setup();
  s.hover(-0.3);
  s.remove();
  assert.equal(s.one.children.length, 0);
  assert.equal(s.registries.of('interactable').get('entity-buttons').action(), null);
  assert.equal(s.hover(-0.3), false);
});

test('ない操作と知らない項目は、置く時点で断る', () => {
  const s = setup();
  const pad = new Keypad(), view = new ObjectView(pad);
  assert.throws(() => view.button(box(0), 'press', 1, { name: 'x' }), /知らない項目 name/);
  view.add(view.button(box(0), 'push'));
  assert.throws(() => s.service.place('other', pad, { view }), /push/);
  assert.equal(s.service.get('other'), undefined);
});

test('押す部品が隠れている間は案内せず、見た目が自分を隠しても更新は続く', () => {
  class Coin extends EntityObject {
    static state = { taken: false };
    static actions = { take: { label: '拾う' } };
    take() { this.state.taken = !this.state.taken; }
  }
  class CoinView extends ObjectView {
    constructor(coin) { super(coin); this.part = this.button(box(0), 'take'); this.add(this.part); }
    update() { this.part.visible = !this.object.state.taken; }
  }
  const { hooks, registries, service } = setup();
  const coin = new Coin(), view = new CoinView(coin);
  service.place('coin', coin, { position: [0, 1.4, 0], view, label: '硬貨' });
  const offered = () => registries.of('interactable').get('entities').action().find(({ group }) => group === 'coin').available();
  const step = () => { hooks.emit('simulation:tick', 1 / 30); hooks.emit('frame', 1 / 60); };
  step();
  assert.equal(offered(), true);
  service.perform('coin', 'take');
  step();
  assert.equal(view.part.visible, false);
  assert.equal(offered(), false);
  view.visible = false; // 見た目が自分全体を隠した場合も、状態が変われば update が呼ばれる
  service.perform('coin', 'take');
  step();
  assert.equal(view.part.visible, true);
});

test('操作した部品の位置を知らせる', async () => {
  const { hooks, press } = setup(), used = [];
  hooks.on('object:use', ({ action, at, hand }) => used.push([action, at.x.toFixed(1), hand]));
  await press(-0.3);
  assert.deepEqual(used, [['press', '-0.3', 'right']]);
});

test('部品を狙っている間のホイールは、1目盛りごとに1つ、回した向きへ選ぶ。狙っていなければ使わない', async () => {
  class Dial extends EntityObject {
    static state = { at: 0, pressed: 0 };
    static actions = { turn: { label: '回す' }, turnBy: { accepts: (step) => step === 1 || step === -1 } };
    turn() { this.state.pressed += 1; }
    turnBy(_player, step) { this.state.at += step; }
  }
  const { hooks, service, scene, view: other, group, at } = setup();
  const make = (id, x, options) => {
    const dial = new Dial(), view = new ObjectView(dial);
    view.add(view.button(box(0), 'turn', null, options));
    service.place(id, dial, { position: [x, 1.4, 0], view });
    return dial;
  };
  const dial = make('dial', -0.7, { wheel: 'turnBy' }), same = make('same', 0.7, { wheel: true });
  scene.updateMatrixWorld(true);
  const hover = (x) => hooks.applyFilters('input:hover', false, at(x), group.position);
  const wheel = async (amount) => {
    const used = hooks.applyFilters('input:wheel', false, amount);
    hooks.emit('simulation:tick', 1 / 30);
    await new Promise((done) => setTimeout(done, 100)); // 続けて回せる間隔を空ける
    return used;
  };
  assert.equal(await wheel(100), false, '何も狙っていない');
  hover(-0.3);
  assert.equal(await wheel(100), false, 'wheel のない部品');
  assert.equal(other.object.state.input, '');
  hover(-0.7);
  assert.equal(await wheel(100), true);
  await wheel(100);
  await wheel(-100);
  assert.equal(dial.state.at, 1);
  await wheel(30);
  assert.equal(dial.state.at, 1, '少しだけ回した分は、ためておく');
  await wheel(30);
  assert.equal(dial.state.at, 2);
  hover(0.7);
  await wheel(-100);
  assert.equal(same.state.pressed, 1);
});

test('wheel の操作が値を受け取らなければ、置く時点で知らせる', () => {
  const { service } = setup();
  class Knob extends EntityObject { static actions = { turn: { label: '回す' } }; turn() {} }
  const knob = new Knob(), view = new ObjectView(knob);
  view.add(view.button(box(0), 'turn', null, { wheel: 'turn' }));
  assert.throws(() => service.place('knob', knob, { view }), /wheel/);
  assert.throws(() => view.button(box(0), 'turn', null, { wheel: 3 }), /wheel/);
});

test('動く乗り物の中の部品も、描画の前に今の位置で狙える', () => {
  const { hover, view, scene } = setup();
  const vehicle = new THREE.Group();
  scene.add(vehicle);
  vehicle.attach(view);
  scene.updateMatrixWorld(true);
  assert.equal(hover(-0.3), 'press');
  vehicle.position.x = 0.6; // 行列は、描画するまで前のフレームのまま
  assert.equal(hover(0.3), 'press');
  assert.equal(hover(-0.6), false);
});
