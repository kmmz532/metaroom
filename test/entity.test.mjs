import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { createPluginHost } from '../src/plugins.js';
import { createRoom as connect, createScreen } from './support/entity-room.mjs';
import { Component, EntityObject } from '../src/world/entity/entity-object.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { EntityWorld, TICK } from '../src/world/entity/entity-world.js';
import { ObjectView } from '../src/world/entity/object-view.js';
import { createRooms } from '../src/world/areas.js';
import { Ball } from '../src/plugins/ball/ball.js';
import { Holdable } from '../src/plugins/objects/holdable.js';
import { Rolling } from '../src/plugins/objects/rolling.js';

class Lamp extends EntityObject {
  static state = { on: true };
  static actions = { toggle: { label: (lamp) => (lamp.state.on ? '消す' : '点ける') } };
  toggle() { this.state.on = !this.state.on; }
}
class ColorLamp extends Lamp {
  static state = { color: 'white' };
  static actions = { changeColor: {} };
  changeColor() { this.state.color = this.state.color === 'white' ? 'orange' : 'white'; }
}
class Mug extends EntityObject { components = { holdable: new Holdable() }; }
const ANSWER = 1;
class Quiz extends EntityObject {
  static state = { phase: 'waiting', question: 0, answers: {}, scores: {}, endsAt: 0 };
  static actions = { start: {}, answer: { accepts: (v) => Number.isInteger(v) && v >= 0 && v < 3 } };
  start() {
    if (this.state.phase === 'question') return this.refuse('出題中');
    Object.assign(this.state, { phase: 'question', question: Math.floor(this.world.random() * 1000), answers: {}, endsAt: this.world.time + 4 });
  }
  answer(player, choice) {
    if (this.state.phase !== 'question') return this.refuse('受付外');
    if (player.id in this.state.answers) return this.refuse('回答済み');
    this.state.answers[player.id] = choice;
  }
  awake() { return this.state.phase === 'question'; }
  tick() {
    if (this.world.time < this.state.endsAt) return;
    this.state.phase = 'result';
    for (const [id, choice] of Object.entries(this.state.answers))
      if (choice === ANSWER) this.state.scores[id] = (this.state.scores[id] ?? 0) + 1;
  }
}

const storage = { x: 0, y: 0.23, z: 0 };
const bounds = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
function room(place, screen) {
  place('lamp', new ColorLamp(), { position: { x: 0, y: 0, z: 1 } });
  place('quiz', new Quiz());
  const ball = new Ball({ storage, radius: 0.23, bounce: 0.65, friction: 2, bounds });
  screen.ballView = new ObjectView(ball);
  place('ball', ball, { position: storage, view: screen.ballView });
  place('mug', new Mug(), { position: { x: 1, y: 0, z: 0 } });
}

const createRoom = (options) => connect(room, options);
const player = (world, id = 'p') => world.join(id, { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: { rightHand: { x: 0, y: 1, z: 0.5 } } });
const quietWorld = (errors = []) => new EntityWorld({ onError: (error) => errors.push(error) });

test('継承した物は親の状態と操作を引き継ぐ', () => {
  const world = quietWorld();
  player(world);
  const lamp = world.add('lamp', new ColorLamp());
  assert.equal(world.perform('p', { id: 'lamp', name: 'toggle' }).ok, true);
  assert.equal(world.perform('p', { id: 'lamp', name: 'changeColor' }).ok, true);
  assert.deepEqual({ ...lamp.state }, { on: false, color: 'orange' });
});

test('ルールの外から状態を変えると、理由付きで失敗する', () => {
  const lamp = quietWorld().add('lamp', new Lamp());
  for (const change of [() => { lamp.state.on = false; }, () => lamp.toggle(), () => { lamp.position = { x: 1, y: 0, z: 0 }; }, () => { lamp.position.x = 1; }])
    assert.throws(change, /ルールの外/);
  assert.equal(lamp.state.on, true);
});

test('actions にないメソッド・不正な値・遠い物は拒否する', () => {
  const world = quietWorld();
  player(world);
  world.add('mug', new Mug());
  world.add('quiz', new Quiz());
  world.add('far', new Lamp(), { position: { x: 9, y: 0, z: 0 } });
  const reason = (id, name, value) => world.perform('p', { id, name, value }).reason;
  assert.equal(reason('mug', 'release'), 'object.unavailable');
  assert.equal(reason('mug', 'constructor'), 'object.unavailable');
  assert.equal(reason('quiz', 'answer', 9), 'object.unavailable');
  assert.equal(reason('quiz', 'start', 'x'), 'object.unavailable');
  assert.equal(reason('quiz', 'answer', 1), '受付外');
  assert.equal(reason('far', 'toggle'), 'object.too-far');
});

test('届く距離は、置くときに物ごとに変えられる', () => {
  const world = quietWorld();
  player(world);
  world.add('far', new Lamp(), { position: { x: 9, y: 0, z: 0 }, reach: 12 });
  assert.equal(world.perform('p', { id: 'far', name: 'toggle' }).ok, true);
  assert.throws(() => world.add('bad', new Lamp(), { reach: 0 }), /reach/);
});

test('ルールが途中で失敗したら変更を残さず、ほかの物は動き続ける', () => {
  class Broken extends EntityObject {
    static state = { count: 0 };
    static actions = { fail: {}, dice: {}, leak: {} };
    fail() { this.state.count = 5; throw new Error('x'); }
    dice() { this.state.count = Math.random(); }
    leak() { this.state.count = () => 1; }
    tick() { this.state.count = 7; throw new Error('tick'); }
  }
  class Clock extends EntityObject { static state = { n: 0 }; tick() { this.state.n++; } }
  const errors = [], world = quietWorld(errors);
  player(world);
  const broken = world.add('broken', new Broken()), clock = world.add('clock', new Clock());
  for (const name of ['fail', 'dice', 'leak']) assert.equal(world.perform('p', { id: 'broken', name }).reason, 'object.failed');
  for (let i = 0; i < 5; i++) world.step();
  assert.equal(broken.state.count, 0);
  assert.equal(clock.state.n, 5);
  assert.equal(errors.length, 4, 'tick の失敗は一度だけ知らせる');
  assert.equal(typeof Math.random(), 'number');
});

test('操作名の重複とメソッドの書き忘れは、置いた時点で失敗する', () => {
  class Twin extends Component { static actions = { toggle: {} }; toggle() {} }
  class TwinLamp extends Lamp { components = { twin: new Twin() }; }
  class Missing extends EntityObject { static actions = { open: {} }; }
  assert.throws(() => quietWorld().add('a', new TwinLamp()), /重複/);
  assert.throws(() => quietWorld().add('b', new Missing()), /メソッド/);
  class LifecycleCollision extends EntityObject {
    static actions = { attach: {} };
    attach() {}
  }
  assert.throws(() => quietWorld().add('c', new LifecycleCollision()), /Core APIのため予約されています/);
});

test('EntityのRoom所属は保存され、親子グループごと移動し、別Roomの操作を拒否する', () => {
  class Carrier extends EntityObject {
    static actions = {
      groupChild: { accepts: (id) => typeof id === 'string' },
      transfer: {}
    };
    groupChild(_player, id) { this.world.object(id).attachTo(this); }
    transfer() { this.room = 'lobby'; }
  }

  const world = quietWorld();
  const carrier = world.add('carrier', new Carrier(), { room: 'hall' });
  const child = world.add('child', new Lamp(), { position: { x: 0.5 }, room: 'hall' });
  const pose = room => ({
    position: { x: 0, y: 0, z: 0 }, yaw: 0, room,
    points: { rightHand: { x: 0, y: 1, z: 0.5 } }
  });

  world.join('p', pose('lobby'));
  assert.deepEqual([...world.actionsFor('p')], [], '別Roomの操作は案内しない');
  assert.equal(world.perform('p', { id: 'carrier', name: 'transfer' }).reason, 'object.wrong-room');

  world.join('p', pose('hall'));
  assert.equal(world.perform('p', { id: 'carrier', name: 'groupChild', value: 'child' }).ok, true);
  assert.equal(child.parent, carrier);
  assert.throws(() => { carrier.room = 'lobby'; }, /ルールの外/);
  assert.equal(world.perform('p', { id: 'carrier', name: 'transfer' }).ok, true);

  assert.equal(carrier.room, 'lobby');
  assert.equal(child.room, 'lobby', '親をRoom移動すると子も同じ所属へ移る');
  assert.equal(child.parent, carrier, 'Room移動で親子関係は切れない');
  assert.equal(world.save().objects.carrier.room, 'lobby');
  assert.equal(world.save().objects.child.room, 'lobby');

  const broken = world.save();
  broken.objects.child.room = 'hall';
  assert.throws(() => world.check(broken), /付いている先/);
  world.join('p', pose('hall'));
  assert.equal(world.perform('p', { id: 'carrier', name: 'transfer' }).reason, 'object.wrong-room');
});

test('entities.placeのRoom所属は操作・Collider・表示へ一貫して反映する', () => {
  const services = {};
  const host = createPluginHost(services);
  let current = 'lobby';
  const rooms = createRooms(host, { current: () => current });
  const lobbyGroup = new THREE.Group();
  const hallGroup = new THREE.Group();
  host.registries.register('room', 'lobby', { group: lobbyGroup, bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 } });
  host.registries.register('room', 'hall', { group: hallGroup, bounds: { minX: 10, maxX: 20, minZ: -5, maxZ: 5 } });
  rooms.updateVisibility();
  const player = { group: new THREE.Group(), rooms };
  const scene = new THREE.Group();
  const entities = services.entities = createEntityService({
    hooks: host.hooks, registries: host.registries, scene, player: () => player
  });
  class HallLamp extends EntityObject {
    static collider = { mode: 'hard', radius: 0.3, height: 1 };
    static actions = { toggle: {} };
    toggle() { this.state.on = !this.state.on; }
    static state = { on: true };
  }
  const lamp = new HallLamp(), view = new ObjectView(lamp);
  entities.place('hall.lamp', lamp, { view, label: 'Hall lamp', parent: hallGroup });

  assert.equal(lamp.room, 'hall', 'Room groupを親にすると所属を推定する');
  assert.equal(view.parent, hallGroup, 'Viewは所属Roomのpresentation groupへ置く');
  host.hooks.emit('simulation:tick', TICK);
  assert.deepEqual(host.registries.of('interactable').get('entities').action(), [],
    '別Roomの操作は案内しない');
  assert.deepEqual(host.hooks.applyFilters('player:colliders', [], { room: 'lobby' }), [],
    '別RoomのColliderは歩行空間に混ぜない');

  current = 'hall';
  rooms.updateVisibility();
  host.hooks.emit('simulation:tick', TICK);
  assert.equal(hallGroup.visible, true);
  assert.equal(host.registries.of('interactable').get('entities').action().length, 1);
  assert.equal(host.hooks.applyFilters('player:colliders', [], { room: 'hall' }).length, 1);
});

test('Guestはtransportが指定したHost以外からのEntity Snapshotを受け付けない', () => {
  const services = {};
  const host = createPluginHost(services);
  const player = { group: new THREE.Group(), rooms: { currentId: () => null } };
  const entities = services.entities = createEntityService({
    hooks: host.hooks, registries: host.registries, scene: new THREE.Group(), player: () => player
  });
  const lamp = new Lamp();
  entities.place('lamp', lamp);
  const link = entities.connect({
    isConnected: () => true,
    isHost: () => false,
    selfId: () => 'guest',
    hostId: () => 'trusted-host',
    members: () => ['trusted-host'],
    send() {}
  });
  const saved = entities.save();
  const changed = structuredClone(saved.objects.lamp);
  changed.states.self.on = false;
  const message = {
    type: 'state', tick: saved.tick + 1, random: saved.random, ack: 0, counts: saved.counts,
    objects: { lamp: changed }, removed: [], players: ['trusted-host', 'guest'],
    refused: [], revealed: {}
  };

  assert.equal(link.receive('impostor', message), false);
  assert.equal(entities.get('lamp').state.on, true, '偽装Snapshotでは状態を変えない');
  assert.equal(link.receive('trusted-host', message), true);
  host.hooks.emit('simulation:tick', TICK);
  assert.equal(entities.get('lamp').state.on, false, '接続先HostのSnapshotは反映する');
});

test('View破棄が失敗してもEntityとColliderの解除を最後まで実行する', () => {
  const one = createScreen(() => {});
  const object = new Lamp();
  const view = new ObjectView(object);
  view.dispose = () => { throw new Error('view cleanup failed'); };
  const remove = one.service.place('cleanup-view', object, { view });

  assert.throws(remove, /表示とColliderを完全に解放できませんでした/);
  assert.equal(one.service.get('cleanup-view'), undefined);
  assert.equal(object.world, null);
  assert.equal(object.id, null);
  assert.equal(object.active, false);
  assert.equal(view.parent, null, 'dispose例外の前にSceneから外す');
});

test('WorldObjectのIDは配置中だけ設定でき、登録中は固定される', () => {
  const world = quietWorld();
  const object = world.add('stable-id', new Lamp());

  assert.throws(() => { object.id = 'changed-id'; }, /Cannot change the id/);
  assert.equal(object.id, 'stable-id');
  assert.equal(world.object('stable-id'), object);
  assert.equal(world.object('changed-id'), undefined);

  assert.equal(world.unplace('stable-id'), true);
  assert.equal(object.id, null, '通常の解除ではIDを空に戻す');
  world.add('placed-again', object);
  assert.equal(object.id, 'placed-again', '解除後は別のIDで再配置できる');
});

test('EntityWorldへの登録に失敗したら、ObjectとComponentの関連付けを全て戻す', () => {
  class Part extends Component {}
  const shared = new Part();
  const partial = new Part();
  class First extends EntityObject { components = { shared }; }
  class Failing extends EntityObject { components = { partial, shared }; }
  const world = quietWorld();
  const first = world.add('first', new First());
  const failed = new Failing();

  assert.throws(() => world.add('failed', failed), /すでに別の物/);
  assert.equal(world.object('failed'), undefined);
  assert.equal(failed.world, null);
  assert.equal(failed.id, null);
  assert.equal(failed.active, false);
  assert.equal(partial.object, null, '先に付けたComponentも解除する');
  assert.equal(shared.object, first, '元のEntityとの関連付けは維持する');
  assert.equal(world.object('first'), first);
});

test('同じComponentインスタンスの重複と破棄済みEntityの登録を拒否する', () => {
  class Part extends Component {}
  const repeated = new Part();
  class Duplicate extends EntityObject { components = { first: repeated, second: repeated }; }
  const world = quietWorld();
  const duplicate = new Duplicate();
  assert.throws(() => world.add('duplicate', duplicate), /同じ Component インスタンス/);
  assert.equal(repeated.object, null);
  assert.equal(duplicate.world, null);

  const disposed = new Lamp();
  disposed.dispose();
  assert.throws(() => world.add('disposed', disposed), /phase disposed/);
  assert.equal(disposed.world, null);
  assert.equal(disposed.id, null);
});

test('EntityWorldの操作と削除条件は同期処理に限定し、asyncによる迂回を拒否する', async () => {
  class AsyncCounter extends EntityObject {
    static state = { count: 0 };
    static actions = { increment: {} };
    async increment() {
      await Promise.resolve();
      this.state.count++;
    }
  }
  class Pot extends EntityObject {}
  const errors = [];
  const world = quietWorld(errors);
  player(world);
  const counter = world.add('counter', new AsyncCounter());

  const result = world.perform('p', { id: 'counter', name: 'increment' });
  assert.deepEqual(result, { ok: false, reason: 'object.failed' });
  assert.equal(counter.state.count, 0, 'Promiseを返した時点で操作を巻き戻す');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(counter.state.count, 0, 'await後の状態変更も許さない');
  assert.ok(errors.some((error) => /同期処理である必要/.test(error.message)));

  world.define('pot', Pot, { canRemove: async () => false });
  const spawned = world.perform('p', { spawn: 'pot' });
  assert.equal(spawned.ok, true);
  const pot = world.object(spawned.id);
  const removal = world.perform('p', { remove: spawned.id });
  assert.deepEqual(removal, { ok: false, reason: 'object.failed' });
  assert.equal(world.object(spawned.id), pot, '非同期 canRemove で削除条件を迂回できない');
});

test('見た目を持たない物は、描画を続けさせない', () => {
  const one = createScreen((place) => place('quiz', new Quiz()));
  one.tick();
  one.frame();
  assert.equal(one.hooks.needsContinuous('frame'), false);
});

test('1人のときも案内から操作でき、View は変化したときだけ更新する', async () => {
  let updates = 0;
  class LampView extends ObjectView { update() { updates++; this.lit = this.object.state.on; } }
  const lamp = new Lamp(), view = new LampView(lamp);
  const one = createScreen((place) => place('lamp', lamp, { view, label: 'ランプ' }));
  one.tick();
  one.frame();
  assert.equal(view.lit, true);
  const [action] = one.registries.of('interactable').get('entities').action();
  assert.equal(`${action.name} ${action.verb}`, 'ランプ 消す');
  for (let i = 0; i < 10; i++) { one.tick(); one.frame(); }
  assert.equal(updates, 1, '静止中は更新しない');
  assert.equal(one.hooks.needsContinuous('frame'), false, '静止中は描画を続けさせない');
  const done = action.run();
  one.tick();
  assert.deepEqual(await done, { ok: true });
  one.frame();
  assert.equal(view.lit, false);
});

test('entities.placeが表示の設定に失敗したら論理Entityも登録解除する', () => {
  const one = createScreen(() => {});
  const object = new Lamp();
  const view = new THREE.Group();
  const parent = {
    add() { throw new Error('mount failed'); },
    worldToLocal(position) { return position; }
  };

  assert.throws(() => one.service.place('broken-place', object, { view, parent }), /mount failed/);
  assert.equal(one.service.get('broken-place'), undefined);
  assert.equal(object.world, null);
  assert.equal(object.id, null);
  assert.equal(object.active, false);
  assert.equal(view.parent, null);
});

test('prompts false は Infinity の操作案内だけを隠し、内部操作の実行は妨げない', async () => {
  class InternalBoard extends EntityObject {
    static state = { value: '' };
    static actions = { write: { accepts: (value) => typeof value === 'string', reach: Infinity } };
    write(_player, value) { this.state.value = value; }
  }
  const one = createScreen((place) => {
    place('internal', new InternalBoard(), { prompts: false });
  });
  one.tick();
  assert.deepEqual(one.registries.of('interactable').get('entities').action(), []);
  const result = one.service.perform('internal', 'write', 'kept');
  one.tick();
  assert.deepEqual(await result, { ok: true });
  assert.equal(one.service.get('internal').state.value, 'kept');
});

test('プラグインを外すと、置いた物も消える', () => {
  const services = {};
  const host = createPluginHost(services);
  const scene = new THREE.Group();
  services.entities = createEntityService({ hooks: host.hooks, registries: host.registries, scene, player: () => null });
  host.use({ id: 'x', setup({ entities }) { const lamp = new Lamp(); entities.place('lamp', lamp, { view: new ObjectView(lamp) }); } });
  assert.equal(scene.children.length, 1);
  host.unload('x');
  assert.equal(scene.children.length, 0);
  assert.equal(services.entities.get('lamp'), undefined);
});

test('Guest の操作は自分の画面ですぐ反映し、確定後も戻らない', () => {
  const { host, screens: { a }, run } = createRoom({ delay: 5 });
  a.service.perform('lamp', 'toggle');
  run(1);
  assert.equal(a.state('lamp').on, false, '自分の画面では即時');
  assert.equal(host.state('lamp').on, true, 'Host にはまだ届いていない');
  for (let i = 0; i < 40; i++) { run(1); assert.equal(a.state('lamp').on, false); }
  assert.equal(host.state('lamp').on, false);
});

test('同時に操作しても両方が数えられ、全員が同じ結果になる', () => {
  const { host, screens: { a, b }, run } = createRoom({ guests: ['a', 'b'], delay: 4, jitter: 2 });
  a.service.perform('lamp', 'toggle');
  b.service.perform('lamp', 'toggle');
  run(60);
  assert.equal(host.state('lamp').on, true, '2回切り替わって元に戻る');
  for (const one of [a, b]) assert.deepEqual(one.objects(), host.objects());
});

test('同時に持とうとしたら1人だけが持ち、もう1人には理由が届く', () => {
  const { host, screens: { a, b }, run } = createRoom({ guests: ['a', 'b'], delay: 4 });
  a.service.perform('mug', 'pickUp');
  b.service.perform('mug', 'pickUp');
  run(40);
  for (const one of [host, a, b]) assert.equal(one.service.get('mug').component(Holdable).state.heldBy, 'a');
  assert.deepEqual(a.notices, []);
  assert.deepEqual(b.notices, ['object.held']);
});

test('時間と乱数を使うルールも全員で一致する', () => {
  const { host, screens: { a, b }, run } = createRoom({ guests: ['a', 'b'] });
  a.service.perform('quiz', 'start');
  run(1);
  const predicted = a.state('quiz').question;
  run(20);
  assert.equal(host.state('quiz').question, predicted, '乱数も先読みと一致する');
  a.service.perform('quiz', 'answer', ANSWER);
  b.service.perform('quiz', 'answer', ANSWER + 1);
  run(160);
  for (const one of [host, a, b]) {
    assert.equal(one.state('quiz').phase, 'result');
    assert.deepEqual({ ...one.state('quiz').scores }, { a: 1 });
  }
});

test('投げたボールは、投げた人にもほかの人にも飛ばずに見え、同じ場所で止まる', (t) => {
  for (const [name, stall, jitter] of [['安定', 0, 0], ['揺れ', 0, 3], ['0.5秒停止', 15, 0]]) {
    const { host, screens: { a, b }, run, stop } = createRoom({ guests: ['a', 'b'], jitter });
    a.service.perform('ball', 'pickUp');
    run(30);
    a.service.perform('ball', 'throw');
    const steps = new Map([[a, 0], [b, 0]]), last = new Map();
    for (let i = 0; i < 300; i++) {
      if (i === 15 && stall) stop(stall);
      run(1);
      for (const one of [a, b]) {
        one.frame(TICK);
        const now = one.ballView.position.clone();
        if (last.has(one)) steps.set(one, Math.max(steps.get(one), now.distanceTo(last.get(one))));
        last.set(one, now);
      }
    }
    const [thrower, watcher] = [steps.get(a), steps.get(b)];
    t.diagnostic(`${name}: 1/30秒の最大移動 投げた人 ${(thrower * 100).toFixed(0)}cm、見ている人 ${(watcher * 100).toFixed(0)}cm`);
    assert.ok(thrower < 0.6 && watcher < 0.6, `${thrower} ${watcher}`);
    for (const one of [a, b]) assert.deepEqual(one.objects(), host.objects());
    assert.equal(host.service.get('ball').component(Rolling).state.resting, true);
  }
});

test('途中参加者は現在の状態を受け取り、離れた人の持ち物は手を離れる', () => {
  const { host, screens: { a }, join, run, leave } = createRoom();
  a.service.perform('mug', 'pickUp');
  a.service.perform('lamp', 'toggle');
  run(20);
  const late = join('late');
  run(30);
  assert.equal(late.state('lamp').on, false);
  assert.equal(late.service.get('mug').component(Holdable).state.heldBy, 'a');
  leave('a');
  run(30);
  for (const one of [host, late, a]) {
    assert.equal(one.service.get('mug').component(Holdable).state.heldBy, null);
    assert.equal(one.service.get('mug').following, null);
  }
});

test('後から置いた物にも、届いている状態を当てる', () => {
  const { host, screens: { a }, run } = createRoom();
  host.service.place('extra', new Lamp());
  host.service.perform('extra', 'toggle');
  run(20);
  a.service.place('extra', new Lamp());
  run(3);
  assert.equal(a.state('extra').on, false);
});

test('場所を問わない操作は離れていても実行でき、onChange は内容が変わったときだけ呼ぶ', () => {
  class Board extends EntityObject {
    static state = { text: '' };
    static actions = { write: { accepts: (v) => typeof v === 'string', reach: Infinity } };
    write(_player, text) { this.state.text = text; }
  }
  const { host, screens: { a }, run, join } = connect((place, one) => {
    one.seen = [];
    place('board', new Board(), { position: { x: 500, y: 0, z: 0 }, onChange: (board) => one.seen.push(board.state.text) });
  });
  a.service.perform('board', 'write', 'x');
  run(40);
  host.service.perform('board', 'write', 'x');
  run(40);
  const late = join('late');
  run(40);
  for (const one of [host, a, late]) assert.deepEqual(one.seen, ['x']);
});

test('誰も操作していない間も、全員の world.time が進む', () => {
  const { host, screens: { a }, run } = createRoom();
  run(300);
  const [here, there] = [host, a].map((one) => one.service.save().tick);
  assert.ok(Math.abs(here - there) <= 5, `${here} ${there}`);
});

test('人の位置で始まる規則は、操作していない参加者にも反応する。位置は間隔を空けて送る', async () => {
  const { EntityClient, EntityHost } = await import('../src/world/entity/entity-session.js');
  class Train extends EntityObject {
    static state = { coming: false };
    awake() { return !this.state.coming; }
    tick() { if (this.world.players.some(({ position }) => position && position.z < -5)) this.state.coming = true; }
  }
  const make = () => { const world = new EntityWorld(); world.add('train', new Train()); return world; };
  const [here, there] = [make(), make()];
  const sent = [];
  const host = new EntityHost(here, { id: 'host', send: (_to, message) => client.receive(structuredClone(message)) });
  const client = new EntityClient(there, { id: 'a', send: (message) => { sent.push(message); host.receive('a', structuredClone(message)); } });
  const pose = (z) => ({ position: { x: 0, y: 0, z }, yaw: 0, points: {} });
  const step = (z) => { client.step({ pose: pose(z) }); host.step({ pose: pose(0) }); };
  for (let i = 0; i < 60; i++) step(0);
  const poses = () => sent.filter(({ type }) => type === 'pose').length;
  assert.equal(poses(), 1); // 立ち止まっている間は、最初の1回だけ
  for (let i = 0; i < 90; i++) step(-i * 0.08); // 3秒で約7 m 歩く
  assert.equal(here.object('train').state.coming, true);
  assert.ok(poses() > 5 && poses() <= 17, `${poses()}件`);
});

test('誰も操作せず物も動いていない間は、何も送らない', () => {
  const { screens: { a }, run, stats } = createRoom();
  stats.messages = 0;
  run(120);
  assert.equal(stats.messages, 0);
  a.service.perform('lamp', 'toggle');
  run(120);
  assert.ok(stats.messages > 0 && stats.messages < 10, `${stats.messages}件`);
});

test('通信量と計算時間を測る', (t) => {
  const { screens: { a }, run, stats } = createRoom({ delay: 6 });
  a.service.perform('ball', 'pickUp');
  run(20);
  a.service.perform('ball', 'throw');
  stats.bytes = 0;
  const start = performance.now();
  run(60);
  t.diagnostic(`ボール1個の移動中 ${(stats.bytes / 2 / 1024).toFixed(1)} KB/s、2画面の計算 1刻み ${((performance.now() - start) / 60).toFixed(2)}ms`);
});

test('保存した状態から再開できる', () => {
  const one = createScreen(room), other = createScreen(room);
  one.service.perform('ball', 'pickUp');
  one.tick();
  one.service.perform('ball', 'throw');
  for (let i = 0; i < 5; i++) one.tick();
  other.tick();
  other.service.load(JSON.parse(JSON.stringify(one.service.save())));
  for (let i = 0; i < 300; i++) { one.tick(); other.tick(); }
  assert.deepEqual(other.objects(), one.objects());
});

test('不正な入力・重複を受け付けず、欠けた後も続けられる', async () => {
  const { EntityHost } = await import('../src/world/entity/entity-session.js');
  const host = new EntityHost(quietWorld(), { id: 'host' });
  const pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} };
  const input = { type: 'input', seq: 1, pose, actions: [] };
  assert.equal(host.receive('stranger', input), false);
  host.receive('x', { type: 'join' });
  for (const bad of [{ pose: { ...pose, yaw: Number.NaN } }, { seq: 0 }, { actions: Array(99).fill({ id: 'a', name: 'b' }) }, { actions: [null] }])
    assert.equal(host.receive('x', { ...input, ...bad }), false);
  assert.equal(host.receive('x', input), true);
  assert.equal(host.receive('x', input), false, '同じ入力は二重に使わない');
  assert.equal(host.receive('x', { ...input, seq: 5 }), true, '1件が欠けても以後の入力は受け付ける');
});

test('Core は特定の物の処理を持たず、物のコードに通信の話が出てこない', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  for (const file of readdirSync(new URL('../src/world/entity/', import.meta.url)))
    assert.doesNotMatch(read(`../src/world/entity/${file}`), /plugins\/|\bball\b|holdable|rolling|\blamp\b/i, file);
  for (const file of ['objects/holdable.js', 'objects/rolling.js', 'ball/ball.js'])
    assert.doesNotMatch(read(`../src/plugins/${file}`), /isHost|multiplayer|\bsend|receive|\block|session/i, file);
});

test('置く前は最初の状態を読め、変更はできない。取り除いた後はエラーになる', () => {
  class Dial extends EntityObject { static state = { at: { n: 3 } }; }
  const dial = new Dial();
  assert.equal(dial.state.at.n, 3);
  assert.throws(() => { dial.state.at.n = 4; }, TypeError);
  const world = new EntityWorld();
  world.add('dial', dial, { state: { at: { n: 5 } } });
  assert.equal(dial.state.at.n, 5);
  world.unplace('dial');
  assert.throws(() => dial.state, /取り除かれています/);
});

test('見た目は、update で読んだほかの物が変わったときも更新される', () => {
  const services = {};
  const host = createPluginHost(services);
  const player = { group: new THREE.Group(), rooms: { currentId: () => null } };
  const entities = services.entities = createEntityService({
    hooks: host.hooks, registries: host.registries, scene: new THREE.Group(), player: () => player
  });
  class Power extends EntityObject {
    static state = { on: false };
    static actions = { toggle: { reach: Infinity } };
    toggle() { this.state.on = !this.state.on; }
  }
  const power = new Power(), other = new Power(), bulb = new EntityObject();
  const seen = [];
  class BulbView extends ObjectView { update() { seen.push(power.state.on); } }
  entities.place('bulb', bulb, { view: new BulbView(bulb) });
  entities.place('power', power);
  entities.place('other', other);
  const frame = () => { host.hooks.emit('simulation:tick', TICK); host.hooks.emit('frame', TICK); };
  for (let i = 0; i < 4; i++) frame();
  const settled = seen.length;
  frame();
  assert.equal(seen.length, settled, '変化がなければ更新しない');
  entities.perform('other', 'toggle');
  frame();
  assert.equal(seen.length, settled, '読んでいない物の変化では更新しない');
  entities.perform('power', 'toggle');
  frame();
  assert.equal(seen.at(-1), true);
  assert.ok(seen.length > settled);
});

test('別の物を持つと前の物は置き、手の中の物の操作は周りの物より後に選ぶ', () => {
  const room = connect((place) => { place('mug', new Mug()); place('pan', new Mug(), { position: [1, 0, 0] }); });
  const { a, host } = room.screens;
  void a.service.perform('mug', 'pickUp');
  room.run(20);
  const names = (id) => a.registries.of('interactable').get(id).action().filter(({ group }) => ['mug', 'pan'].includes(group)).map(({ group, key }) => `${group}:${key}`);
  assert.deepEqual([names('entities'), names('entities-held')], [['pan:pickUp'], ['mug:putDown']]);
  assert.equal(a.registries.of('interactable').get('entities-held').stage, 'fallback');
  void a.service.perform('pan', 'pickUp');
  room.run(20);
  for (const one of [host, a])
    assert.deepEqual(['mug', 'pan'].map((id) => one.service.get(id).component(Holdable).state.heldBy), [null, 'a']);
});

test('tick が状態を読むだけなら変化とせず、変えた刻みと失敗した刻みは正しく扱う', () => {
  class Watcher extends EntityObject {
    static state = { level: 0, list: [1, 2] };
    tick() {
      if (this.state.list.length !== 2) return;
      if (this.world.time > 0.1 && this.state.level === 0) this.state.level = 1;
      if (this.world.time > 0.2) { this.state.list.push(3); this.state.level = NaN; }
    }
  }
  const errors = [];
  const world = new EntityWorld({ onError: (error) => errors.push(error) });
  const watcher = world.add('watcher', new Watcher());
  world.changed.clear();
  world.step();
  assert.equal(world.changed.size, 0);
  while (world.time < 0.15) world.step();
  assert.deepEqual([...world.changed], ['watcher']);
  assert.equal(watcher.state.level, 1);

  // 数でない値は受け付けず、変える前へ戻す。戻した後も同じ結果になる
  while (world.time < 0.4) world.step();
  assert.equal(errors.length, 1);
  assert.deepEqual(world.dataFor('watcher').states.self, { level: 1, list: [1, 2] });
});
