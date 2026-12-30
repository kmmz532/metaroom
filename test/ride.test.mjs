import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createCharacter } from '../src/player/character.js';
import { withColliderSupports } from '../src/player/spatial.js';
import { connectPlayer } from '../src/plugins/multiplayer/local-player.js';
import { createHooks, createRegistries } from '../src/plugins.js';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { EntityWorld } from '../src/world/entity/entity-world.js';
import { ObjectView } from '../src/world/entity/object-view.js';

const box = (w, h, d) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
const near = (actual, expected, message) => actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-3, `${message ?? ''} ${actual} ≠ ${expected}`));
const at = ({ position: { x, y, z } }) => [x, y, z];

// 床が 0.4 m の高さにある乗り物と、その上に立つ人
function setup({ bounds = null, seat = false } = {}) {
  const hooks = createHooks(), registries = createRegistries(hooks), scene = new THREE.Scene(), actor = new THREE.Group();
  const colliders = () => hooks.applyFilters('player:colliders', []);
  const turns = [];
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const character = createCharacter({
    actor, hipY: () => 0.8,
    movement: {
      onTurn: (yaw) => turns.push(yaw),
      world: {
        ceiling: Infinity, colliders, supports: () => withColliderSupports([], colliders()),
        clampToRoom(pos, r) { if (bounds) { pos.x = clamp(pos.x, -bounds + r, bounds - r); pos.z = clamp(pos.z, -bounds + r, bounds - r); } return true; }
      }
    }
  });
  const player = { group: actor, movement: character.movement };
  const service = createEntityService({ hooks, registries, scene, player: () => player });
  const train = new (class Train extends EntityObject {})(), view = new ObjectView(train), floor = box(4, 0.4, 2);
  floor.position.y = 0.2;
  view.add(view.solid(floor));
  if (seat) {
    const bench = box(0.5, 0.45, 0.5);
    bench.position.set(1, 0.625, 0);
    view.add(view.seat(bench, { yaw: Math.PI / 2 }));
  }
  service.place('train', train, { view });
  actor.position.set(1, 0.4, 0.5);
  const step = (move = { forward: 0, right: 0 }, dt = 1 / 60) => character.step(dt, move);
  step();
  return { hooks, registries, service, character, actor, view, step, turns, player };
}

test('足場が動くと、上に立つ人も同じだけ動き、回ると向きと視点も回る', () => {
  const { actor, view, step, turns, service } = setup();
  view.position.set(3, 0.5, -2);
  step();
  near(at(actor), [4, 0.9, -1.5]);
  view.rotation.y = Math.PI / 2;
  step();
  near(at(actor), [3.5, 0.9, -3], '物の中心の周りを回る');
  near([actor.rotation.y, turns.reduce((a, b) => a + b, 0)], [Math.PI / 2, Math.PI / 2]);
  const ride = service.ride();
  assert.equal(ride.id, 'train');
  near([...at(ride), ride.yaw], [1, 0.4, 0.5, 0], '乗り物から見た位置は変わらない');
});

test('走る乗り物の中で、歩く・跳ぶ・降りる', () => {
  const { actor, view, step, character, service } = setup();
  const run = (frames, move) => { for (let i = 0; i < frames; i++) { view.position.x += 0.25; step(move); } }; // 15 m/s
  run(30, { forward: -1, right: 0 });
  assert.ok(actor.position.z < 0 && Math.abs(actor.position.x - view.position.x - 1) < 1e-6, '中を歩ける');
  character.movement.startJump();
  run(10);
  assert.ok(character.movement.jump.active);
  assert.ok(Math.abs(actor.position.x - view.position.x - 1) < 1e-6, '跳んでいる間も置いていかれない');
  run(60);
  near([actor.position.y], [0.4]);
  for (let i = 0; i < 90; i++) step({ forward: -1, right: 0 });
  assert.deepEqual([actor.position.y, service.ride()], [0, null], '縁から降りると、乗り物から離れる');
  const x = actor.position.x;
  run(5);
  assert.equal(actor.position.x, x);
});

test('乗っている間に別の場所へ移された人には、乗り物の動きを加えない', () => {
  const { actor, view, step, service } = setup();
  view.position.x = 50;
  step();
  actor.position.set(0, 0, 20);
  view.position.x = 0;
  step();
  near(at(actor), [0, 0, 20]);
  assert.equal(service.ride(), null);
});

test('昇降機は、上下どちらの速い動きでも足が離れない', () => {
  const { actor, view, step, character } = setup();
  for (const speed of [0.3, -0.3]) for (let i = 0; i < 20; i++) {
    view.position.y += speed;
    step();
    near([actor.position.y], [view.position.y + 0.4]);
    assert.equal(character.movement.jump.active, false);
  }
});

test('部屋の範囲を出る乗り物の中では、範囲で止まらない。中にある間と、降りた後は止まる', () => {
  const { actor, view, step, character } = setup({ bounds: 5 });
  view.position.x = 10;
  step({ forward: 0, right: 0.5 });
  assert.ok(actor.position.x > 10, `${actor.position.x}`);
  assert.equal(character.movement.leavesRoom(), true);
  view.position.x = 0;
  step({ forward: 0, right: 0.5 });
  assert.equal(character.movement.leavesRoom(), false);
  character.reset();
  actor.position.set(8, 0, 0);
  step({ forward: 0, right: 0.5 });
  assert.equal(actor.position.x, 4.75);
});

test('落ちている間に足元より少し上に現れた床へ、着地する', () => {
  const { actor, view, step, character } = setup();
  view.visible = false;
  step(undefined, 0.1);
  assert.ok(actor.position.y < 0.4 && character.movement.jump.active);
  view.visible = true;
  step();
  near([actor.position.y], [0.4]);
  assert.equal(character.movement.jump.active, false);
});

test('床に座った人も一緒に動く。大きさが 0 になった足場には、飛ばされない', () => {
  const { actor, view, step, character } = setup();
  character.sitting.sitOnFloor();
  for (let i = 0; i < 120; i++) step();
  const before = at(actor);
  view.position.x = 2;
  view.rotation.y = 0.3;
  step();
  view.rotation.y = 0;
  step();
  near(at(actor), [before[0] + 2, before[1], before[2]]);
  view.scale.setScalar(0);
  step();
  assert.ok(at(actor).every(Number.isFinite) && actor.position.x > 1);
});

test('seat の部品には座れ、座った人は物と一緒に動く', () => {
  const { actor, registries, view, step, character, service } = setup({ seat: true });
  const [{ seat }] = registries.of('seat').values();
  near([seat.x, seat.wz, seat.seatY, seat.faceYaw], [1, 0, 0.85, Math.PI / 2]);
  view.position.x = 5;
  step();
  near([seat.x], [6]);
  character.sitting.sitDown(seat);
  for (let i = 0; i < 240 && character.sitState.phase !== 'seated'; i++) { view.position.x += 0.05; step(); }
  step();
  assert.equal(character.sitState.phase, 'seated');
  const offset = actor.position.x - view.position.x;
  view.position.x += 3;
  step();
  near([actor.position.x - view.position.x], [offset]);
  assert.equal(service.ride().id, 'train');
  assert.equal(service.get('train').seats.length, 1);
});

test('規則は riders で乗っている人を読み、届いた姿勢は物の今の位置に合わせる', () => {
  const world = new EntityWorld({ onError: (error) => { throw error; } });
  class Train extends EntityObject { static actions = { go: { label: '出す', reach: Infinity } }; go() { this.position = { x: 10, y: 0, z: 0 }; } }
  const train = new Train(), chair = new (class Chair extends EntityObject { static actions = { fix: { label: '付ける', reach: Infinity } }; fix() { this.attachTo(this.world.object('train')); } })();
  world.add('train', train);
  world.add('chair', chair, { position: { x: 1, y: 0, z: 0 } });
  const pose = (id) => ({ position: { x: 1, y: 0.4, z: 0 }, yaw: 0, points: { rightHand: { x: 1.3, y: 1, z: 0 } }, room: null, ride: { id, position: { x: 1, y: 0.4, z: 0 }, yaw: 0 } });
  world.join('a', pose('train'));
  world.join('b', { ...pose('train'), ride: undefined });
  assert.deepEqual(train.riders.map(({ id }) => id), ['a']);
  world.perform('a', { id: 'chair', name: 'fix' });
  world.join('b', pose('chair'));
  assert.deepEqual(train.riders.map(({ id }) => id), ['a', 'b'], '付いた物に乗る人を含む');
  world.perform('a', { id: 'train', name: 'go' });
  world.join('a', pose('train')); // 走り出す前に送った位置が、後から届く
  near([...at(world.player('a')), world.player('a').at('rightHand').x], [11, 0.4, 0, 11.3]);
});

test('ほかの参加者は、送られた時刻の位置ではなく、見えている乗り物の上に表示する', () => {
  const { hooks, service, view, player } = setup();
  const rooms = { currentId: () => null, get: () => null };
  connectPlayer({ hooks, entities: service }, { ...player, rooms }, { update() {}, isSeatOccupied: () => false });
  const sent = hooks.applyFilters('multiplayer:action', {});
  const action = hooks.applyFilters('multiplayer:receive-action', {}, JSON.parse(JSON.stringify(sent)));
  assert.equal(action.ride.id, 'train');
  const remote = createCharacter({ locate: (state) => hooks.applyFilters('multiplayer:locate', { position: state.position, heading: state.heading }, state.action), now: () => 0 });
  remote.receive({ p: [1, 0.4, 0.5, 0], pose: Array(8).fill(0), action, time: 0 });
  near(at(remote.actor), [1, 0.4, 0.5]);
  view.position.x = 30;
  remote.follow(1 / 60);
  near(at(remote.actor), [31, 0.4, 0.5]);
  for (const ride of [{ id: 'train' }, { id: 'train', yaw: NaN, position: { x: 0, y: 0, z: 0 } }, 'train'])
    assert.equal(hooks.applyFilters('multiplayer:receive-action', {}, { ride }).ride, undefined);
});

test('保存した内容を復元した物は、次の描画から、その位置に見える', () => {
  const { hooks, service, view } = setup();
  const saved = service.save();
  saved.objects.train.position = { x: 40, y: 0, z: 0 };
  saved.moved = ['train'];
  service.load(saved);
  hooks.emit('frame', 1 / 240, null);
  near(at(view), [40, 0, 0]);
});

test('走る物の上で持っている物は、描く時点の手の位置にあり、遅れない', () => {
  const { hooks, service, view, step, actor } = setup();
  class Key extends EntityObject {
    static actions = { take: { label: '持つ', reach: 3 } };
    take(player) { this.follow({ player: player.id, point: 'rightHand' }); }
  }
  const key = new Key(), shown = new ObjectView(key);
  service.place('key', key, { position: [1, 0.4, 0.5], view: shown });
  service.perform('key', 'take');
  hooks.emit('simulation:tick', 1 / 20);
  assert.ok(key.following);
  hooks.emit('frame', 1 / 60, null);
  const hand = () => shown.position.clone().sub(actor.position).toArray();
  hooks.emit('player:render', null);
  const held = hand();
  for (let k = 1; k < 4; k += 1) {
    view.position.x = k * 0.5;
    step();
    hooks.emit('player:render', null);
    near(hand(), held);
    hooks.emit('frame', 1 / 60, null);
  }
});

test('物が動いたら、描画を待たずに、部品も動いた先の位置で判定できる', () => {
  const { hooks, service, view } = setup();
  const [floor] = view.children;
  view.updateMatrixWorld(true);
  const before = floor.matrixWorld.elements[12];
  const saved = service.save();
  saved.objects.train.position = { x: 40, y: 0, z: 0 };
  saved.moved = ['train'];
  service.load(saved);
  hooks.emit('frame', 1 / 60, null);
  near([floor.matrixWorld.elements[12]], [before + 40]);
});
