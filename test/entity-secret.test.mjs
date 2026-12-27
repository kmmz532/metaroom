// Host だけが持つ状態（secret）と、参加者ごとに見せる内容（reveal）
import assert from 'node:assert/strict';
import test from 'node:test';
import { Component, EntityObject } from '../src/world/entity/entity-object.js';
import { EntityWorld } from '../src/world/entity/entity-world.js';
import { ObjectView } from '../src/world/entity/object-view.js';
import { createRoom as connect, createScreen } from './support/entity-room.mjs';

const CARDS = Array.from({ length: 12 }, (_, i) => `card-${String.fromCharCode(97 + i)}`);
class CardTable extends EntityObject {
  static state = { table: [], counts: {}, claps: 0 };
  static secret = { deck: [], hands: {} };
  static actions = {
    deal: { reach: Infinity }, draw: { reach: Infinity }, clap: { reach: Infinity },
    play: { accepts: Number.isInteger, reach: Infinity }, spoil: { reach: Infinity }, swallow: { reach: Infinity }
  };
  reveal(player) { return { hand: this.secret.hands[player.id] ?? [] }; }
  deal() {
    const deck = [...CARDS];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(this.world.secretRandom() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    Object.assign(this.secret, { deck, hands: {} });
    Object.assign(this.state, { table: [], counts: {} });
  }
  draw(player) {
    const card = this.secret.deck.pop();
    if (card === undefined) return this.refuse('山札がありません');
    const hand = (this.secret.hands[player.id] ??= []);
    hand.push(card);
    this.state.counts[player.id] = hand.length;
  }
  play(player, index) {
    const hand = this.secret.hands[player.id] ?? [];
    if (index < 0 || index >= hand.length) return this.refuse('そのカードはありません');
    this.state.table.push(...hand.splice(index, 1));
    this.state.counts[player.id] = hand.length;
  }
  clap() { this.state.claps++; }
  spoil() { this.secret.deck.length = 0; this.state.claps = 99; throw new Error('途中で失敗'); }
  swallow() { this.state.claps = 50; try { this.secret.deck.pop(); } catch { /* 握りつぶしても先に動かさない */ } }
  playerLeft(player) { delete this.secret.hands[player.id]; delete this.state.counts[player.id]; }
}
const fill = (place, one) => {
  one.table = new CardTable();
  one.shown = [];
  one.view = new ObjectView(one.table);
  one.view.update = () => one.shown.push(one.table.revealed?.hand.length ?? null);
  place('table', one.table, { view: one.view });
};
const hand = (one) => [...one.table.revealed.hand];
const act = async (room, one, ...action) => {
  const result = one.service.perform('table', ...action);
  room.run(40);
  return result;
};
const cardsIn = (text) => CARDS.filter((card) => text.includes(card));

test('手札は本人の画面だけに届き、通信にもほかの人の札と山札が流れない', async () => {
  const room = connect(fill, { guests: ['a', 'b'] }), { host, screens: { a, b }, sent } = room;
  assert.deepEqual(await act(room, a, 'deal'), { ok: true });
  for (const one of [host, a, a, b]) assert.deepEqual(await act(room, one, 'draw'), { ok: true });
  assert.deepEqual([host, a, b].map((one) => hand(one).length), [1, 2, 1]);
  assert.equal(new Set([host, a, b].flatMap(hand)).size, 4);
  assert.deepEqual({ ...b.table.state.counts }, { host: 1, a: 2, b: 1 });
  assert.deepEqual(cardsIn(sent.a.join()), hand(a).sort());
  assert.deepEqual(cardsIn(sent.b.join()), hand(b).sort());
  a.frame();
  assert.equal(a.shown.at(-1), 2, '見せる内容が変わると、見た目を更新する');

  const [card] = hand(a);
  await act(room, a, 'play', 0);
  for (const one of [host, a, b]) assert.deepEqual([...one.table.state.table], [card]);
  assert.equal(hand(a).length, 1);
  // 途中参加者には、出した札だけが見える
  const late = room.join('late');
  room.run(40);
  assert.deepEqual(hand(late), []);
  assert.deepEqual(cardsIn(sent.late.join()), [card]);
});

test('secret を使う操作は Host の結果を待ち、使わない操作はすぐ反映する', async () => {
  const room = connect(fill, { delay: 6 }), { screens: { a } } = room;
  let settled = null;
  a.service.perform('table', 'draw').then((result) => { settled = result; });
  a.service.perform('table', 'clap');
  room.run(2);
  await new Promise(setImmediate);
  assert.equal(settled, null);
  assert.equal(a.table.state.claps, 1);
  room.run(40);
  await new Promise(setImmediate);
  assert.deepEqual(settled, { ok: false, reason: '山札がありません' });
  assert.deepEqual(a.notices, ['山札がありません']);
  // 例外を握りつぶす規則でも、参加者の画面で途中までの変更を見せない
  const swallowed = a.service.perform('table', 'swallow');
  room.run(2);
  assert.equal(a.table.state.claps, 1);
  room.run(40);
  assert.equal((await swallowed).ok, true);
  assert.equal(a.table.state.claps, 50);
});

test('同時に引いても同じ札を配らず、最後の1枚は1人だけが受け取る', async () => {
  const room = connect(fill, { guests: ['a', 'b'], delay: 5, jitter: 3 }), { host, screens: { a, b } } = room;
  await act(room, host, 'deal');
  for (let i = 0; i < CARDS.length - 1; i++) await act(room, host, 'draw');
  const both = [a, b].map((one) => one.service.perform('table', 'draw'));
  room.run(60);
  assert.deepEqual((await Promise.all(both)).map(({ ok }) => ok).sort(), [false, true]);
  assert.deepEqual([host, a, b].flatMap(hand).sort(), CARDS);
});

test('規則の外では読めず、失敗した操作は secret も元に戻す', async () => {
  const errors = console.error; console.error = () => {};
  try {
    const room = connect(fill), { host, screens: { a } } = room;
    await act(room, host, 'deal');
    for (const one of [host, a]) assert.throws(() => one.table.secret, /reveal\(\) の中でだけ/);
    assert.throws(() => { host.table.revealed.hand.push('x'); }, /ルールの外/);
    const before = JSON.stringify(host.service.save().secrets);
    assert.equal((await act(room, a, 'spoil')).reason, 'object.failed');
    assert.equal(JSON.stringify(host.service.save().secrets), before);
    assert.equal(host.table.state.claps, 0);
    class Peeking extends EntityObject {
      static actions = { look: { reach: Infinity } };
      reveal() { return 1; }
      look() { return this.revealed; }
    }
    const one = createScreen((place) => place('peek', new Peeking()));
    const looked = one.service.perform('peek', 'look');
    one.tick();
    assert.equal((await looked).ok, false, '画面ごとに違う値は、規則では使えない');
  } finally { console.error = errors; }
});

test('state へ移した値は、後から secret を変えても変わらない', () => {
  class Box extends EntityObject {
    static state = { open: null };
    static secret = { inside: { items: [1] } };
    static actions = { open: {}, add: {} };
    open() { this.state.open = this.secret.inside; }
    add() { this.secret.inside.items.push(2); }
  }
  const world = new EntityWorld(), box = world.add('box', new Box());
  world.join('p', { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} });
  for (const name of ['open', 'add']) assert.equal(world.perform('p', { id: 'box', name }).ok, true);
  assert.deepEqual([...box.state.open.items], [1]);
});

test('時間で進む規則と部品でも使え、参加者の画面ではエラーにならない', async () => {
  class Fuse extends Component {
    static state = { rang: false };
    static secret = { ticks: 20 };
    tick() { if (--this.secret.ticks <= 0) this.state.rang = true; }
    awake() { return !this.state.rang; }
    reveal(player) { return player.id === 'a' ? this.secret.ticks > 0 : null; }
  }
  class Clock extends EntityObject { components = { fuse: new Fuse() }; }
  const logged = [], errors = console.error; console.error = (error) => logged.push(error);
  const room = connect((place) => place('clock', new Clock()), { guests: ['a', 'b'] });
  room.run(40);
  console.error = errors;
  const fuse = (one) => one.service.get('clock').component(Fuse);
  for (const one of [room.host, room.screens.a, room.screens.b]) assert.equal(fuse(one).state.rang, true);
  assert.deepEqual([room.host, room.screens.a, room.screens.b].map((one) => fuse(one).revealed), [null, false, null]);
  assert.deepEqual(logged, []);
  assert.ok(!room.sent.a.join().includes('ticks'));
});

test('保存は Host の secret を含み、形が合わない内容では何も変えない', async () => {
  const room = connect(fill), { host, screens: { a } } = room;
  await act(room, host, 'deal');
  await act(room, host, 'draw');
  await act(room, a, 'draw');
  const saved = JSON.parse(JSON.stringify(host.service.save())), mine = hand(a);
  assert.equal(a.service.save().secrets, undefined);
  await act(room, a, 'draw');
  const before = JSON.stringify(host.service.save());
  assert.throws(() => host.service.load({ ...saved, secrets: { table: { self: 1 } } }), /secret/);
  assert.equal(JSON.stringify(host.service.save()), before);
  host.service.load(saved);
  room.run(40);
  assert.deepEqual(hand(a), mine);
  assert.equal(host.service.save().secrets.table.self.deck.length, CARDS.length - 2);
});

test('Host が別の部屋にいても参加者だけで進み、Host には札を配らない', async () => {
  const room = connect((place, one) => {
    one.table = new CardTable();
    place('table', one.table, { room: 'parlor' });
  }, { guests: ['a', 'b'] }), { host, screens: { a, b } } = room;
  host.room = 'lobby';
  a.room = b.room = 'parlor';
  room.run(40);
  for (const [one, action] of [[a, 'deal'], [a, 'draw'], [b, 'draw']]) assert.deepEqual(await act(room, one, action), { ok: true });
  assert.deepEqual([a, b].map((one) => hand(one).length), [1, 1]);
  assert.equal((await act(room, host, 'draw')).ok, false);
  assert.deepEqual({ ...host.table.state.counts }, { a: 1, b: 1 });
});

test('Host がいなくなると、secret を使う物は最初の状態に戻る', async () => {
  let connected = true;
  const one = createScreen(fill), sent = [];
  const end = one.service.connect({
    isConnected: () => connected, isHost: () => false, selfId: () => 'a', hostId: () => 'host', members: () => ['host'],
    send: (_to, message) => sent.push(message)
  });
  one.tick();
  const { objects } = createScreen(fill).service.save();
  objects.table.states.self.claps = 5;
  end.receive('host', { type: 'state', tick: 1, random: 1, counts: {}, ack: 0, objects, removed: [], players: ['host', 'a'], refused: [], revealed: { table: { self: { hand: ['x'] } } } });
  one.tick();
  assert.equal(one.table.state.claps, 5);
  assert.deepEqual(hand(one), ['x']);
  const waiting = one.service.perform('table', 'draw');
  one.tick();
  connected = false;
  one.tick();
  assert.deepEqual(await waiting, { ok: false, reason: 'object.unavailable' }, '結果の届かない操作も終わる');
  assert.equal(one.table.state.claps, 0);
  assert.deepEqual(hand(one), []);
  const dealt = one.service.perform('table', 'deal');
  one.tick();
  assert.equal((await dealt).ok, true);
});

test('増やした物の secret も Host だけが持つ', async () => {
  class Card extends EntityObject {
    static secret = { face: '' };
    static actions = { peek: { reach: Infinity }, copy: { reach: Infinity } };
    static state = { peeking: null };
    peek(player) { this.state.peeking = player.id; }
    copy() { this.world.clone(this); }
    reveal(player) { return this.state.peeking === player.id ? this.secret.face : null; }
  }
  class Dealer extends EntityObject {
    static actions = { put: { reach: Infinity } };
    put() { this.world.spawn('card').secret.face = 'joker'; }
  }
  const room = connect((place, one) => { one.service.define('card', Card); place('dealer', new Dealer()); }, { guests: ['a', 'b'] });
  const { host, screens: { a, b }, sent } = room;
  const run = async (promise) => { room.run(40); return promise; };
  assert.equal((await run(a.service.perform('dealer', 'put'))).ok, true);
  const id = Object.keys(host.objects()).find((key) => key.startsWith('card#'));
  await run(b.service.perform(id, 'copy'));
  const copied = Object.keys(host.objects()).find((key) => key.startsWith('card#') && key !== id);
  assert.ok(!sent.a.join().includes('joker') && !sent.b.join().includes('joker'));
  await run(a.service.perform(copied, 'peek'));
  assert.equal(a.service.get(copied).revealed, 'joker');
  assert.equal(b.service.get(copied).revealed, null);
  assert.ok(!sent.b.join().includes('joker'));
  await run(b.service.remove(copied));
  assert.equal(a.service.get(copied), undefined);
});
