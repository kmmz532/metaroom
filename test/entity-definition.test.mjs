import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { InteractionReach } from '../src/interaction/interaction-reach.js';
import { createHooks, createRegistries } from '../src/plugins.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { Component, EntityObject } from '../src/world/entity/entity-object.js';
import { EntityWorld } from '../src/world/entity/entity-world.js';

const quiet = () => { const errors = []; return { errors, world: new EntityWorld({ onError: (error) => errors.push(error.message) }) }; };
const near = { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} };
const wire = (world) => JSON.parse(JSON.stringify(world.save()));

test('state・secret に項目を足しても、古い保存データをほかの物ごと復元できる', () => {
  class OldDoor extends EntityObject { static state = { open: false }; static secret = { code: 1 }; }
  class Door extends OldDoor { static state = { locked: true }; static secret = { tries: 3 }; reveal() { return { ...this.secret }; } }
  class Lamp extends EntityObject { static state = { on: false }; }
  const { world: old } = quiet(), { world, errors } = quiet();
  old.add('door', new OldDoor(), { state: { open: true } });
  old.add('lamp', new Lamp(), { state: { on: true } });
  const door = world.add('door', new Door()), lamp = world.add('lamp', new Lamp());
  const saved = wire(old);
  world.check(saved);
  world.load(saved);
  assert.deepEqual({ ...door.state }, { open: true, locked: true });
  assert.equal(lamp.state.on, true);
  world.join('p', near);
  assert.deepEqual(world.revealFor('door', 'p').self, { code: 1, tries: 3 });
  assert.deepEqual(errors, []);
});

test('部品の状態は名前で対応し、順番の変更・追加・削除で入れ替わらない', () => {
  class Count extends Component { static state = { n: 0 }; }
  const made = (components) => { const box = new EntityObject(); box.components = components; return box; };
  const { world: old } = quiet(), { world, errors } = quiet();
  old.add('box', made({ left: new Count(), right: new Count(), gone: new Count() }));
  const saved = wire(old);
  Object.assign(saved.objects.box.states, { left: { n: 1 }, right: { n: 2 }, gone: { n: 3 } });
  const box = world.add('box', made({ added: new Count(), right: new Count(), left: new Count() }));
  world.check(saved);
  world.load(saved);
  const { left, right, added } = box.components;
  assert.deepEqual([left.state.n, right.state.n, added.state.n], [1, 2, 0]);
  assert.deepEqual(Object.keys(world.dataFor('box').states).sort(), ['added', 'left', 'right', 'self']);
  assert.equal(world.components(Count).length, 3, '同じ種類の部品も全て返す');
  assert.throws(() => { box.components.late = new Count(); }, TypeError);
  for (const name of ['self', '1st', '__proto__x'])
    assert.throws(() => world.add('bad', made({ [name]: new Count() })), /部品の名前/);
  assert.deepEqual(errors, []);
});

test('状態から決めた当たり判定は、途中参加と失敗した操作の後でも状態と一致する', () => {
  class Door extends EntityObject {
    static state = { open: false };
    static actions = { toggle: {}, broken: {} };
    static collider = (door) => (door.state.open ? 'none' : { mode: 'hard', size: [1, 0.2] });
    toggle() { this.state.open = !this.state.open; }
    broken() { this.toggle(); throw new Error('failed'); }
  }
  const { world } = quiet(), { world: late } = quiet();
  const door = world.add('door', new Door()), seen = late.add('door', new Door());
  world.join('p', near);
  assert.equal(door.colliderMode, 'hard');
  world.perform('p', { id: 'door', name: 'broken' });
  assert.equal(door.colliderMode, 'hard');
  world.perform('p', { id: 'door', name: 'toggle' });
  assert.equal(door.colliderMode, 'none');
  late.load(wire(world));
  assert.equal(seen.colliderMode, 'none');
});

test('本体が使う名前は、操作・メソッド・欄のどれに付けても置くときに知らせる', () => {
  const { world } = quiet();
  for (const name of ['parent', 'children', 'tick', 'awake', 'reveal', 'playerLeft', 'seats', 'colliders', 'state', 'toString']) {
    class Wrong extends EntityObject { static actions = { [name]: {} }; }
    assert.throws(() => world.add('wrong', new Wrong()), /予約されています/, name);
  }
  class PartAction extends Component { static actions = { tick: {} }; tick() {} }
  class Part extends EntityObject { components = { part: new PartAction() }; }
  assert.throws(() => world.add('wrong', new Part()), /予約されています/);

  class Field extends EntityObject { state = { open: false }; }
  assert.throws(() => world.add('wrong', new Field()), /static state = /);
  class Getter extends EntityObject { get parent() { return 1; } }
  assert.throws(() => world.add('wrong', new Getter()), /parent は本体が使う名前/);
  class Fine extends EntityObject { note = 1; tick() {} awake() { return false; } dispose() { return super.dispose(); } }
  world.add('fine', new Fine());
  assert.equal(world.object('wrong'), undefined);
});

test('規則の中の this.world から、保存・進行・参加者の出入りは触れない', () => {
  const { world } = quiet();
  const object = world.add('box', new EntityObject());
  for (const name of ['save', 'load', 'step', 'perform', 'join', 'leave', 'dataOf', 'setAuthority', 'unplace'])
    assert.equal(name in object.world, false, name);
  assert.equal(object.world.object('box'), object);
  world.unplace('box');
  assert.equal(object.world, null);
});

test('硬い当たり判定の物は、自分の判定に遮られずに操作でき、手前の壁には遮られる', () => {
  class Door extends EntityObject {
    static state = { open: false };
    static actions = { toggle: {} };
    static collider = (door) => (door.state.open ? 'none' : { mode: 'hard', size: [0.2, 1.6], height: 2.2, top: false });
    toggle() { this.state.open = !this.state.open; }
  }
  const hooks = createHooks(), registries = createRegistries(hooks);
  const player = { group: new THREE.Group() };
  const service = createEntityService({ hooks, registries, scene: new THREE.Scene(), player: () => player });
  service.place('door', new Door(), { position: [1, 0, 0] });
  hooks.emit('simulation:tick', 1 / 30);
  const [action] = registries.of('interactable').get('entities').action();
  const walls = [];
  const reach = new InteractionReach({ position: () => player.group.position,
    colliders: () => [...hooks.applyFilters('player:colliders', [], { room: null }), ...walls] });
  assert.equal(hooks.applyFilters('player:colliders', [], { room: null }).length, 1);
  assert.equal(reach.obstacle(action), null);
  walls.push({ minX: 0.4, maxX: 0.6, minZ: -2, maxZ: 2, minY: 0, height: 3 });
  assert.equal(reach.obstacle(action).reason, 'occluded');
});

test('保存した後に配置を直すと、動かしていない物は新しい位置に置き、動かした物は保存した位置へ戻す', () => {
  class Lamp extends EntityObject { static state = { on: false }; }
  const service = () => createEntityService({ hooks: createHooks(), registries: createRegistries(), scene: new THREE.Scene(), player: () => null });
  const old = service(), next = service();
  old.place('fixed', new Lamp(), { position: [1, 0, 0], state: { on: true } });
  old.place('carried', new Lamp(), { position: [2, 0, 0] });
  const saved = JSON.parse(JSON.stringify(old.save()));
  assert.deepEqual(saved.moved, []);
  Object.assign(saved.objects.carried.position, { x: 5 });
  old.load({ ...saved, moved: ['carried'] });
  const kept = JSON.parse(JSON.stringify(old.save()));
  assert.deepEqual(kept.moved, ['carried']);
  next.place('fixed', new Lamp(), { position: [1.2, 0, 0], yaw: 1 });
  next.place('carried', new Lamp(), { position: [2.2, 0, 0] });
  next.load(kept);
  const [fixed, carried] = [next.get('fixed'), next.get('carried')];
  assert.deepEqual([fixed.position.x, fixed.yaw, fixed.state.on, carried.position.x], [1.2, 1, true, 5]);
});

test('保存した後に置く部屋を直すと、動かしていない物は新しい部屋に置く', () => {
  class Stand extends EntityObject { static state = { count: 0 }; }
  const service = () => {
    const registries = createRegistries();
    for (const id of ['old', 'new']) registries.register('room', id, {});
    return createEntityService({ hooks: createHooks(), registries, scene: new THREE.Scene(), player: () => null });
  };
  const before = service(), after = service();
  before.place('stand', new Stand(), { room: 'old', state: { count: 2 } });
  after.place('stand', new Stand(), { room: 'new' });
  after.load(JSON.parse(JSON.stringify(before.save())));
  const { room, state } = after.get('stand');
  assert.deepEqual([room, state.count], ['new', 2]);
});
