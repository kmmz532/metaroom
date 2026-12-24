import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { createHooks, createPluginHost, createRegistries } from '../src/plugins.js';
import { Component, EntityObject } from '../src/world/entity/entity-object.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { EntityWorld, TICK } from '../src/world/entity/entity-world.js';
import { ObjectView } from '../src/world/entity/object-view.js';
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
class Mug extends EntityObject { components = [new Holdable()]; }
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

// 1つの画面。本体と同じサービスを、描画なしで動かす
function screen({ fill = room } = {}) {
  const hooks = createHooks(), registries = createRegistries(hooks), group = new THREE.Group(), notices = [];
  const service = createEntityService({ hooks, registries, scene: new THREE.Group(), player: () => ({ group }), notify: (text) => notices.push(text) });
  const one = {
    service, group, notices, registries, hooks, objects: () => service.save().objects,
    state: (id) => service.get(id).state, frame: (dt = 1 / 60) => hooks.emit('frame', dt),
    tick: () => hooks.emit('simulation:tick', TICK)
  };
  fill(service.place, one);
  return one;
}

// 遅れのある通信でつないだ部屋。delay は片道の刻み数、jitter はそれに足す揺れ。順序は保つ
function createRoom({ guests = ['a'], delay = 3, jitter = 0 } = {}) {
  let now = 0, noise = 1, stalledUntil = 0;
  const wires = [], stats = { messages: 0, bytes: 0 }, members = new Set();
  const wire = (deliver) => {
    const queue = [];
    let last = 0;
    wires.push(() => { while (queue[0]?.at <= now) deliver(queue.shift().message); });
    return (message) => {
      noise = (noise * 48271) % 2147483647;
      last = Math.max(last, Math.max(now, stalledUntil) + delay + (noise % (jitter + 1)));
      const text = JSON.stringify(message);
      queue.push({ at: last, message: JSON.parse(text) });
      stats.messages++;
      stats.bytes += text.length;
    };
  };
  const host = screen(), screens = { host }, toGuest = {};
  const hostEnd = host.service.connect({
    isConnected: () => true, isHost: () => true, selfId: () => 'host', hostId: () => 'host',
    members: () => [...members], send: (to, message) => toGuest[to]?.(message)
  });
  const join = (id) => {
    const guest = screen();
    members.add(id);
    const toHost = wire((message) => members.has(id) && hostEnd.receive(id, message));
    const end = guest.service.connect({
      isConnected: () => members.has(id), isHost: () => false, selfId: () => id, hostId: () => 'host',
      members: () => ['host'], send: (_to, message) => toHost(message)
    });
    toGuest[id] = wire((message) => members.has(id) && end.receive('host', message));
    screens[id] = guest;
    return guest;
  };
  for (const id of guests) join(id);
  const run = (ticks) => {
    for (let i = 0; i < ticks; i++) {
      now++;
      for (const deliver of wires) deliver();
      for (const one of Object.values(screens)) one.tick();
    }
  };
  run(30);
  return { host, screens, join, run, stats, leave: (id) => members.delete(id), stop: (ticks) => { stalledUntil = now + ticks; } };
}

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
  class TwinLamp extends Lamp { components = [new Twin()]; }
  class Missing extends EntityObject { static actions = { open: {} }; }
  assert.throws(() => quietWorld().add('a', new TwinLamp()), /重複/);
  assert.throws(() => quietWorld().add('b', new Missing()), /メソッド/);
});

test('1人のときも案内から操作でき、View は変化したときだけ更新する', async () => {
  let updates = 0;
  class LampView extends ObjectView { update() { updates++; this.lit = this.object.state.on; } }
  const lamp = new Lamp(), view = new LampView(lamp);
  const one = screen({ fill: (place) => place('lamp', lamp, { view, label: 'ランプ' }) });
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
  const one = screen(), other = screen();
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
