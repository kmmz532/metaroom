import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { Component, EntityObject } from '../experiments/object-classes/core/entity.js';
import { Motion } from '../experiments/object-classes/core/motion.js';
import { Client, Host } from '../experiments/object-classes/core/session.js';
import { World } from '../experiments/object-classes/core/world.js';
import { Ball, Mug } from '../experiments/object-classes/objects/ball.js';
import { ColorLamp, Lamp } from '../experiments/object-classes/objects/lamp.js';
import { Quiz, QUESTIONS } from '../experiments/object-classes/objects/quiz.js';

const base = new URL('../experiments/object-classes/', import.meta.url);
const colliders = [
  { minX: -5, maxX: 5, minZ: -4, maxZ: 4, minY: -1, topY: 0 },
  { minX: -6, maxX: -5, minZ: -4, maxZ: 4, minY: 0, height: 3 },
  { minX: 5, maxX: 6, minZ: -4, maxZ: 4, minY: 0, height: 3 },
  { minX: -5, maxX: 5, minZ: -5, maxZ: -4, minY: 0, height: 3 },
  { minX: -5, maxX: 5, minZ: 4, maxZ: 5, minY: 0, height: 3 }
];
function createWorld() {
  const world = new World({ colliders, seed: 7 });
  world.add('lamp', new ColorLamp(), { position: [0, 0, 1] });
  world.add('quiz', new Quiz(), { position: [0, 0, 0] });
  world.add('ball', new Ball(), { position: [0, 0.23, 0] });
  world.add('ball-2', new Ball(), { position: [2, 0.23, 2] });
  world.add('mug', new Mug(), { position: [1, 0, 0] });
  return world;
}
const pose = (x = 0, z = 0, yaw = 0) => ({
  position: { x, y: 0, z }, yaw, points: { rightHand: { x: x + Math.sin(yaw) * 0.5, y: 1, z: z + Math.cos(yaw) * 0.5 } }
});
const act = (object, name, value) => ({ object, name, ...(value !== undefined && { value }) });

// 遅れのある通信路。delay は片道の刻み数、jitter はそれに足す揺れ。順序は保つ
function createSession({ guests = ['a'], delay = 3, jitter = 0 } = {}) {
  let now = 0, noise = 1, stalledUntil = 0;
  const wires = [];
  const wire = (deliver) => {
    const queue = [];
    let last = 0;
    wires.push(() => { while (queue[0]?.at <= now) deliver(queue.shift().message); });
    return (message) => {
      noise = (noise * 48271) % 2147483647;
      last = Math.max(last, Math.max(now, stalledUntil) + delay + (noise % (jitter + 1)));
      queue.push({ at: last, message: JSON.parse(JSON.stringify(message)) });
      stats.bytes += JSON.stringify(message).length;
    };
  };
  const stats = { bytes: 0 };
  const host = new Host(createWorld());
  const clients = {};
  const join = (id) => {
    const corrections = [], refusals = [];
    const client = new Client(createWorld(), {
      id, send: wire((message) => host.receive(id, message)),
      onCorrected: (difference) => corrections.push(difference), onRefused: (refusal) => refusals.push(refusal)
    });
    host.connect(id, wire((message) => client.receive(message)));
    clients[id] = Object.assign(client, { corrections, refusals });
    return client;
  };
  for (const id of guests) join(id);
  const run = (ticks, inputs = {}) => {
    for (let i = 0; i < ticks; i++) {
      now++;
      for (const deliver of wires) deliver();
      const input = (id) => ({ pose: inputs[id]?.pose ?? pose(), actions: i === 0 ? inputs[id]?.actions ?? [] : [] });
      host.step(input('host'));
      for (const [id, client] of Object.entries(clients)) client.step(input(id));
    }
  };
  run(20);
  return { host, clients, join, run, stats, stop: (ticks) => { stalledUntil = now + ticks; } };
}
const objectsOf = (world) => world.save().objects;
const largest = (corrections, id) => Math.max(0, ...corrections.map((c) => c[id] ? Math.hypot(c[id].x, c[id].y, c[id].z) : 0));

test('継承した物は親の状態と操作を引き継ぐ', () => {
  const world = createWorld();
  world.join('p');
  assert.deepEqual({ ...world.object('lamp').state }, { on: true, color: 'white' });
  assert.equal(world.perform('p', act('lamp', 'toggle')).ok, true);
  assert.equal(world.perform('p', act('lamp', 'changeColor')).ok, true);
  assert.deepEqual({ ...world.object('lamp').state }, { on: false, color: 'orange' });
});

test('ルールの外から状態を変えると、理由付きで失敗する', () => {
  const world = createWorld();
  const lamp = world.object('lamp');
  assert.throws(() => { lamp.state.on = false; }, /ルールの外/);
  assert.throws(() => lamp.toggle(), /ルールの外/);
  assert.throws(() => { lamp.position = { x: 1, y: 0, z: 0 }; }, /ルールの外/);
  assert.throws(() => { lamp.position.x = 1; }, /ルールの外/);
  assert.equal(lamp.state.on, true);
});

test('actions にないメソッド・不正な値・遠い物は拒否する', () => {
  const world = createWorld();
  world.join('p');
  assert.equal(world.perform('p', act('ball', 'release')).code, 'unknown-action');
  assert.equal(world.perform('p', act('ball', 'constructor')).code, 'unknown-action');
  assert.equal(world.perform('p', act('quiz', 'answer', 9)).code, 'invalid-value');
  assert.equal(world.perform('p', act('lamp', 'toggle', 'x')).code, 'invalid-value');
  assert.equal(world.perform('p', act('quiz', 'answer', 1)).code, 'not-accepting');
  world.step([{ player: 'p', pose: pose(5, 4) }]);
  assert.equal(world.perform('p', act('lamp', 'toggle')).code, 'too-far');
});

test('ルールが途中で失敗したら、変更を残さない', () => {
  class Broken extends EntityObject {
    static state = { count: 0 };
    static actions = { fail: {}, dice: {}, leak: {} };
    fail() { this.state.count = 5; throw new Error('x'); }
    dice() { this.state.count = Math.random(); }
    leak() { this.state.count = () => 1; }
  }
  const world = new World();
  world.join('p');
  world.add('broken', new Broken());
  for (const name of ['fail', 'dice', 'leak']) assert.equal(world.perform('p', act('broken', name)).code, 'rule-error');
  assert.equal(world.object('broken').state.count, 0);
  assert.equal(typeof Math.random(), 'number');
});

test('操作名の重複とメソッドの書き忘れは、置いた時点で失敗する', () => {
  class Twin extends Component { static actions = { toggle: {} }; toggle() {} }
  class TwinLamp extends Lamp { components = [new Twin()]; }
  class Missing extends EntityObject { static actions = { open: {} }; }
  assert.throws(() => new World().add('a', new TwinLamp()), /重複/);
  assert.throws(() => new World().add('b', new Missing()), /メソッド/);
});

test('Guest の操作は自分の画面ですぐ反映し、確定後も戻らない', () => {
  const { host, clients: { a }, run } = createSession({ delay: 5 });
  run(1, { a: { actions: [act('lamp', 'toggle')] } });
  assert.equal(a.world.object('lamp').state.on, false, '自分の画面では即時');
  assert.equal(host.world.object('lamp').state.on, true, 'Host にはまだ届いていない');
  for (let i = 0; i < 30; i++) { run(1); assert.equal(a.world.object('lamp').state.on, false); }
  assert.equal(host.world.object('lamp').state.on, false);
});

test('同時に操作しても両方が数えられ、全員が同じ結果になる', () => {
  const { host, clients: { a, b }, run } = createSession({ guests: ['a', 'b'], delay: 4, jitter: 2 });
  run(1, { a: { actions: [act('lamp', 'toggle')] }, b: { actions: [act('lamp', 'toggle')] } });
  run(40);
  assert.equal(host.world.object('lamp').state.on, true, '2回切り替わって元に戻る');
  assert.deepEqual(objectsOf(a.world), objectsOf(host.world));
  assert.deepEqual(objectsOf(b.world), objectsOf(host.world));
});

test('同時に持とうとしたら1人だけが持ち、もう1人には理由が届く', () => {
  const { host, clients: { a, b }, run } = createSession({ guests: ['a', 'b'], delay: 4 });
  const take = { actions: [act('ball', 'pickUp')] };
  run(1, { a: take, b: take });
  run(40);
  assert.equal(host.world.object('ball').components[0].state.heldBy, 'a');
  assert.equal(b.world.object('ball').components[0].state.heldBy, 'a');
  assert.deepEqual(a.refusals, []);
  assert.deepEqual(b.refusals, [{ object: 'ball', name: 'pickUp', code: 'already-held' }]);
});

test('クイズは出題・回答・時間切れ・採点まで全員で一致する', () => {
  const { host, clients: { a, b }, run } = createSession({ guests: ['a', 'b'], delay: 3 });
  run(1, { a: { actions: [act('quiz', 'start')] } });
  assert.equal(a.world.object('quiz').state.phase, 'question');
  const predicted = a.world.object('quiz').state.question;
  run(20);
  const { question } = host.world.object('quiz').state;
  assert.equal(predicted, question, '乱数も先読みと一致する');
  const right = QUESTIONS[question].answer;
  run(1, { a: { actions: [act('quiz', 'answer', right)] }, b: { actions: [act('quiz', 'answer', (right + 1) % 3)] } });
  run(20);
  assert.equal(host.world.object('quiz').state.phase, 'question', 'Host の回答を待つ');
  run(320);
  for (const world of [host.world, a.world, b.world]) {
    assert.equal(world.object('quiz').state.phase, 'result');
    assert.deepEqual({ ...world.object('quiz').state.scores }, { a: 1 });
  }
});

test('投げたボールは遅れがあっても補正が目立たず、最後に一致する', (t) => {
  for (const [delay, jitter] of [[3, 0], [6, 0], [3, 2], [6, 4]]) {
    const { host, clients: { a }, run } = createSession({ delay, jitter });
    run(1, { a: { actions: [act('ball', 'pickUp')] } });
    run(30);
    a.corrections.length = 0;
    run(1, { a: { actions: [act('ball', 'throw')] } });
    run(300);
    const error = largest(a.corrections, 'ball');
    t.diagnostic(`片道${Math.round(delay * 33)}ms・揺れ${Math.round(jitter * 33)}ms: 最大補正 ${(error * 100).toFixed(1)}cm`);
    if (!jitter) assert.ok(error < 0.01, `補正 ${error}m`);
    assert.deepEqual(objectsOf(a.world), objectsOf(host.world));
    assert.equal(host.world.object('ball').components[1].state.resting, true);
  }
});

test('ボールの飛行中に通信が詰まっても、表示は飛ばず、再開後に一致する', (t) => {
  for (const stall of [4, 15]) {
    const { host, clients: { a }, run, stop } = createSession({ delay: 3 });
    const motion = new Motion(a.world.object('ball').position);
    const onCorrected = a.onCorrected;
    a.onCorrected = (difference) => { onCorrected(difference); if (difference.ball) motion.corrected(difference.ball); };
    let shown = null, step = 0;
    const show = (ticks, inputs) => {
      for (let i = 0; i < ticks; i++) {
        run(1, i === 0 ? inputs : {});
        motion.stepped(a.world.object('ball').position);
        for (const alpha of [0.5, 1]) {
          const next = motion.sample(alpha, 1 / 60);
          if (shown) step = Math.max(step, Math.hypot(next.x - shown.x, next.y - shown.y, next.z - shown.z));
          shown = next;
        }
      }
    };
    show(30, { a: { actions: [act('ball', 'pickUp')] } });
    step = 0;
    show(5, { a: { actions: [act('ball', 'throw')] } });
    stop(stall);
    show(300);
    t.diagnostic(`詰まり${Math.round(stall * 33)}ms: 1フレームの最大移動 ${(step * 100).toFixed(1)}cm`);
    assert.ok(step < 0.3, `${step}m`);
    assert.deepEqual(objectsOf(a.world), objectsOf(host.world));
    assert.ok(a.pending < 20);
  }
});

test('途中参加者は現在の状態を受け取り、離脱者の持ち物は手を離れる', () => {
  const { host, clients: { a }, join, run } = createSession();
  run(1, { a: { actions: [act('mug', 'pickUp'), act('lamp', 'toggle')] } });
  run(20);
  const late = join('late');
  run(20);
  assert.deepEqual(objectsOf(late.world), objectsOf(host.world));
  assert.equal(late.world.object('mug').components[0].state.heldBy, 'a');
  assert.ok(a.ready);
  host.disconnect('a');
  run(20);
  assert.equal(late.world.object('mug').components[0].state.heldBy, null);
  assert.equal(late.world.object('mug').following, null);
  assert.equal(late.world.player('a'), undefined);
});

test('保存した状態から再開できる', () => {
  const world = createWorld();
  world.step([{ player: 'p', pose: pose(), actions: [act('ball', 'pickUp')] }]);
  world.step([{ player: 'p', pose: pose(), actions: [act('ball', 'throw')] }]);
  const text = JSON.stringify(world.save());
  const restored = createWorld();
  restored.load(JSON.parse(text));
  for (let i = 0; i < 200; i++) { world.step(); restored.step(); }
  assert.deepEqual(restored.save(), world.save());
});

test('不正な入力・重複を受け付けず、欠けた後も続けられる', () => {
  const { host } = createSession({ guests: [] });
  host.connect('x', () => {});
  const input = { type: 'input', seq: 1, pose: pose(), actions: [] };
  assert.equal(host.receive('stranger', input), false);
  assert.equal(host.receive('x', { ...input, pose: { ...pose(), yaw: NaN } }), false);
  assert.equal(host.receive('x', { ...input, seq: 0 }), false);
  assert.equal(host.receive('x', { ...input, actions: Array(99).fill(act('lamp', 'toggle')) }), false);
  assert.equal(host.receive('x', input), true);
  assert.equal(host.receive('x', input), false, '同じ入力は二重に使わない');
  assert.equal(host.receive('x', { ...input, seq: 5 }), true, '1件が欠けても以後の入力は受け付ける');
});

test('Core は Plugin がなくても動き、特定の物の処理を持たない', () => {
  const world = new World();
  world.join('p');
  world.add('lamp', new Lamp());
  assert.equal(world.perform('p', act('lamp', 'toggle')).ok, true);
  world.step();
  for (const file of readdirSync(new URL('core/', base))) {
    const text = readFileSync(new URL(`core/${file}`, base), 'utf8');
    assert.doesNotMatch(text, /plugins\/|objects\/|ball|hold|throw(?!\s+(new|error|\())|roll|quiz|lamp/i, file);
  }
});

test('物と Plugin のコードに通信の話が出てこない', () => {
  for (const dir of ['objects/', 'plugins/'])
    for (const file of readdirSync(new URL(dir, base))) {
      const text = readFileSync(new URL(dir + file, base), 'utf8');
      assert.doesNotMatch(text, /isHost|multiplayer|send|receive|lock|sync|client|host|remote|session/i, file);
    }
});

test('通信量と計算し直しの時間を測る', (t) => {
  const { clients: { a }, run, stats } = createSession({ delay: 6 });
  stats.bytes = 0;
  run(300);
  t.diagnostic(`静止中 ${(stats.bytes / 10 / 1024).toFixed(1)} KB/s`);
  run(1, { a: { actions: [act('ball', 'pickUp')] } });
  run(20);
  stats.bytes = 0;
  run(1, { a: { actions: [act('ball', 'throw')] } });
  const start = performance.now();
  run(59);
  t.diagnostic(`ボール1個の移動中 ${(stats.bytes / 2 / 1024).toFixed(1)} KB/s、Host と Guest の計算 1刻み ${((performance.now() - start) / 59).toFixed(2)}ms（未確定 ${a.pending}）`);
});
