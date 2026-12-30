// 通信相手から届く不正・巨大な内容で、画面と規則が止まらないことを確かめる
import assert from 'node:assert/strict';
import test from 'node:test';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { EntityClient, EntityHost } from '../src/world/entity/entity-session.js';
import { EntityWorld } from '../src/world/entity/entity-world.js';

class Board extends EntityObject {
  static state = { text: '', ticks: 0 };
  // 作者が型を確かめ忘れた条件
  static actions = { write: { accepts: (value) => value.length <= 10 }, press: {} };
  write(_player, text) { this.state.text = text; }
  press() { this.state.ticks++; }
}
class Block extends EntityObject {}

const pose = { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} };
function setup(Session, options) {
  const errors = [], sent = [];
  const world = new EntityWorld({ onError: (error) => errors.push(error) });
  world.define('block', Block, { canSpawn: () => true });
  world.add('board', new Board());
  const session = new Session(world, { id: 'me', send: (...message) => sent.push(message.at(-1)), ...options });
  return { world, session, errors, sent };
}
function hostWith(...guests) {
  const it = setup(EntityHost);
  const seq = {};
  for (const id of guests) it.session.receive(id, { type: 'join' });
  return {
    ...it,
    input: (id, ...actions) => it.session.receive(id, { type: 'input', seq: (seq[id] = (seq[id] ?? 0) + 1), pose, actions }),
    run: (ticks = 6) => { for (let i = 0; i < ticks; i++) it.session.step({ pose }); }
  };
}
const block = (parent) => ({ type: 'block', position: { x: 0, y: 0, z: 0 }, yaw: 0, velocity: { x: 0, y: 0, z: 0 }, following: null, states: { self: {} }, ...(parent && { parent }) });
const state = (over = {}) => ({ type: 'state', tick: 10, random: 1, ack: 0, counts: {}, objects: {}, removed: [], players: ['me'], refused: [], revealed: {}, ...over });

test('accepts が例外を出す値が届いても、その操作だけを断り、ほかの参加者の操作は進む', () => {
  const { world, input, run, sent } = hostWith('bad', 'good');
  input('bad', { id: 'board', name: 'write' }, { id: 'board', name: 'write', value: 5 });
  input('good', { id: 'board', name: 'press' });
  const before = world.tick;
  run();
  assert.equal(world.object('board').state.ticks, 1);
  assert.equal(world.object('board').state.text, '');
  assert.equal(world.tick, before + 6);
  assert.ok(sent.some((message) => message.refused.length === 1 || message.refused.length === 2));
});

test('不正な操作と増加の要求を断り、規則は動き続ける', () => {
  const { world, input, run } = hostWith('bad');
  const far = { x: 1e300, y: 0, z: 0 };
  for (const action of [
    { id: '__proto__', name: 'constructor' }, { id: 'board', name: 'constructor' }, { id: 'board', name: '__proto__' },
    { id: 'board', name: 'press', value: { a: 1 } }, { remove: 'board' }, { remove: '__proto__' },
    { spawn: '__proto__' }, { spawn: 'missing' }, { spawn: 'block', position: null }, { spawn: 'block', position: far },
    { spawn: 'block', yaw: '0' }, { spawn: 'block', state: [] }, { spawn: 'block', state: { unknown: 1 } }
  ]) { input('bad', action); run(); }
  assert.deepEqual(world.objects.map(({ id }) => id), ['board']);
  assert.equal(world.object('board').state.ticks, 0);
  input('bad', { id: 'board', name: 'press' });
  run();
  assert.equal(world.object('board').state.ticks, 1);
});

test('Clientは不正なackを拒否し、保存復元で戻ったWorld tickは受け入れる', () => {
  const { world, session } = setup(EntityClient);
  assert.equal(session.receive(state()), true);
  session.step({ pose });
  session.step({ pose, actions: [{ id: 'board', name: 'press' }] });
  assert.equal(session.pending, 1);
  assert.equal(world.object('board').state.ticks, 1);

  assert.equal(session.receive(state({ tick: 11, ack: '1' })), false);
  assert.equal(session.receive(state({ tick: 11, ack: 2 })), false);
  assert.equal(session.pending, 1, '不正な確認番号で未確定操作を消さない');
  assert.equal(world.object('board').state.ticks, 1);

  assert.equal(session.receive(state({
    tick: 9, ack: 1, objects: { board: world.dataFor('board') }
  })), true, 'Hostが保存状態を復元すると論理tickは戻りうる');
  assert.equal(session.pending, 0);
  assert.equal(session.receive(state({ tick: 8, ack: 0 })), false, '操作ackは単調増加を維持する');
});

test('大量の入力はためる量に上限があり、処理は止まらない', () => {
  const { world, input, run } = hostWith('bad');
  let accepted = 0;
  for (let i = 0; i < 5000; i++) if (input('bad', ...Array(8).fill({ id: 'board', name: 'press' }))) accepted++;
  assert.ok(accepted <= 90);
  run(100);
  assert.equal(world.object('board').state.ticks, accepted * 8);
});

test('輪になった親子関係や形の壊れた状態を、参加者は受け取らない', () => {
  const { world, session } = setup(EntityClient);
  assert.equal(session.receive(state({ objects: { 'block#1': block(), 'block#2': block('block#1') } })), true);
  session.step({ pose });
  assert.equal(world.object('block#2').parent, world.object('block#1'));
  const chain = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`block#${i + 10}`, block(`block#${i + 11}`)]));
  for (const bad of [
    { objects: { 'block#1': block('block#2') } }, { objects: { 'block#3': block('block#3') } }, { objects: chain },
    { counts: { me: 'x' } }, { counts: { me: 2 ** 53 } }, { counts: { me: -1 } }, { counts: [] }, { objects: [] },
    { tick: 1.5 }, { random: null }, { players: [1] }, { removed: null }, { refused: null }, { revealed: null }
  ]) assert.equal(session.receive(state({ tick: 11, ...bad })), false, JSON.stringify(bad).slice(0, 80));
  session.step({ pose });
  assert.equal(world.object('block#1').parent, null);
});

test('1つの物の状態だけが壊れていれば、その物を保ち、ほかの物は更新する', () => {
  const { world, session, errors } = setup(EntityClient);
  const board = world.dataFor('board');
  for (const bad of [null, 5, {}, { ...board, position: { x: 'a', y: 0, z: 0 } }, { ...board, states: [] },
    { ...board, following: { player: 'me', point: 'rightHand', right: 'a', up: 0, forward: 0 } }]) {
    assert.equal(session.receive(state({ objects: { board: bad, 'block#1': block() } })), true);
    session.step({ pose });
    assert.deepEqual(world.dataFor('board'), board);
    assert.ok(world.object('block#1'));
  }
  assert.ok(errors.length >= 1);
});

test('いない参加者が持ったままの保存内容を復元すると、物は手を離れ、また持てる', async () => {
  const { Holdable } = await import('../src/plugins/objects/holdable.js');
  const { createRoom, createScreen } = await import('./support/entity-room.mjs');
  class Can extends EntityObject { components = { holdable: new Holdable() }; }
  const fill = (place) => place('can', new Can(), { position: { x: 1, y: 0, z: 0 } });
  const room = createRoom(fill), { host, screens: { a } } = room;
  a.service.perform('can', 'pickUp');
  room.run(20);
  const saved = JSON.parse(JSON.stringify(host.service.save()));
  assert.equal(saved.objects.can.following.player, 'a');

  const next = createScreen(fill);
  for (const players of [saved.players, null, { a: 5 }]) {
    next.service.load({ ...saved, players: players ?? undefined });
    if (!players) continue;
    const can = next.service.get('can');
    assert.equal(can.following, null);
    assert.equal(can.component(Holdable).state.heldBy, null);
    const picked = next.service.perform('can', 'pickUp');
    next.tick();
    assert.equal((await picked).ok, true);
  }

  // 参加中の人が持っている物は、復元しても持ったまま
  host.service.load(saved);
  room.run(20);
  assert.equal(host.service.get('can').following.player, 'a');
});

test('持ったまま保存した物を復元すると、持ち方は今の指定に従い、参加者にも届く', async () => {
  const { Holdable } = await import('../src/plugins/objects/holdable.js');
  const { createRoom } = await import('./support/entity-room.mjs');
  const roomWith = (grip) => createRoom((place) => {
    class Can extends EntityObject { components = { holdable: new Holdable(grip) }; }
    place('can', new Can(), { position: { x: 1, y: 0, z: 0 } });
  });
  const before = roomWith({ offset: { up: 0.3 }, turn: [1, 0, 0] });
  before.screens.a.service.perform('can', 'pickUp');
  before.run(20);
  const saved = JSON.parse(JSON.stringify(before.host.service.save()));
  assert.deepEqual(saved.objects.can.following.turn, [1, 0, 0]);

  const after = roomWith({ offset: { up: -0.05 }, turn: [0, 0, 2] });
  after.run(5);
  after.host.service.load(saved);
  after.run(20);
  for (const { service } of [after.host, after.screens.a]) {
    const { player, up, turn } = service.get('can').following;
    assert.deepEqual({ player, up, turn }, { player: 'a', up: -0.05, turn: [0, 0, 2] });
  }
});
