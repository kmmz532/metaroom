// 動かしている途中での物の追加・削除・複製と、物に物を付けるまとまり
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createPluginHost } from '../src/plugins.js';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { EntityWorld } from '../src/world/entity/entity-world.js';
import { ObjectView } from '../src/world/entity/object-view.js';
import { createRoom as connect, createScreen } from './support/entity-room.mjs';

class Seed extends EntityObject {
  static state = { size: 1 };
  static actions = { grow: { reach: Infinity } };
  grow() { this.state.size++; }
}
class Tray extends EntityObject {
  static actions = {
    shift: { accepts: Number.isFinite, reach: Infinity }, turn: { accepts: Number.isFinite, reach: Infinity },
    take: { reach: Infinity }
  };
  shift(_player, x) { this.position = { ...this.position, x: this.position.x + x }; }
  turn(_player, yaw) { this.yaw += yaw; }
  take(player) { this.follow(player.point('rightHand')); }
}
// ルールの中から増減させる
class Gardener extends EntityObject {
  static state = { planted: 0 };
  static actions = {
    plant: { reach: Infinity }, uproot: { accepts: (id) => typeof id === 'string', reach: Infinity },
    group: { accepts: Array.isArray, reach: Infinity }, copy: { accepts: (id) => typeof id === 'string', reach: Infinity },
    spoil: { reach: Infinity }
  };
  plant() { this.world.spawn('seed', { position: { x: ++this.state.planted, y: 0, z: 0 } }); }
  uproot(_player, id) { this.world.remove(this.world.object(id)); }
  group(_player, [child, parent]) { this.world.object(child).attachTo(parent ? this.world.object(parent) : null); }
  copy(_player, id) { this.world.clone(this.world.object(id), { position: { x: 0, y: 0, z: 9 } }); }
  spoil() {
    const [first] = this.world.objects.filter((object) => object instanceof Seed);
    this.world.spawn('seed');
    this.world.remove(first);
    this.state.planted = 99;
    throw new Error('途中で失敗');
  }
}

const fill = (place, one) => {
  one.views = new Set();
  const view = (object) => { const made = new ObjectView(object); one.views.add(made); return made; };
  one.service.define('seed', Seed, { view, canSpawn: (_player, { state }) => state === undefined || (Number.isInteger(state.size) && state.size < 10) });
  one.service.define('tray', Tray, { view });
  place('gardener', new Gardener());
};
const ids = (one) => Object.keys(one.objects()).filter((id) => id.includes('#')).sort();
const same = (room, ...others) => {
  for (const one of others) assert.deepEqual(one.objects(), room.host.objects());
};
async function settled(room, promise, ticks = 40) { room.run(ticks); return promise; }

test('増やした物は全員の画面に現れ、操作でき、取り除くと全員の画面から消える', async () => {
  const room = connect(fill), { host, screens: { a } } = room;
  const { ok, object } = await settled(room, a.service.spawn('seed', { position: new THREE.Vector3(1, 2, 3), state: { size: 4 } }));
  assert.equal(ok, true);
  assert.deepEqual(ids(host), [object.id]);
  assert.equal(a.service.get(object.id), object, '計算し直しても、返した個体が有効である');
  assert.equal(a.views.size, 1, '計算し直しても、表示を作り直さない');
  assert.deepEqual({ ...host.service.get(object.id).position }, { x: 1, y: 2, z: 3 });
  await settled(room, host.service.perform(object.id, 'grow'));
  assert.equal(object.state.size, 5);
  const late = room.join('late');
  room.run(40);
  same(room, a, late);

  assert.equal((await settled(room, late.service.remove(object.id))).ok, true);
  for (const one of [host, a, late]) {
    assert.deepEqual(ids(one), []);
    for (const view of one.views) assert.equal(view.parent, null);
  }
  assert.throws(() => object.state, /取り除かれています/);
});

test('同時に増やしても、それぞれの個体が残り、id が全員で一致する', async () => {
  const room = connect(fill, { guests: ['a', 'b'], delay: 6 }), { host, screens: { a, b } } = room;
  const made = [host, a, b].map((one) => one.service.spawn('seed'));
  const [x, y] = [a.service.perform('gardener', 'plant'), b.service.perform('gardener', 'plant')];
  room.run(60);
  const results = await Promise.all(made);
  await Promise.all([x, y]);
  assert.equal(ids(host).length, 5);
  [host, a, b].forEach((one, i) => assert.equal(one.service.get(results[i].object.id), results[i].object));
  assert.deepEqual(host.service.get('gardener').state.planted, 2);
  same(room, a, b);
});

test('同時に取り除いても1回だけ成立し、許可されない要求は拒否する', async () => {
  const room = connect((place, one) => {
    fill(place, one);
    one.service.define('sealed', Seed, { canSpawn: (player) => player.id === 'host', canRemove: () => false });
  }, { guests: ['a', 'b'] });
  const { host, screens: { a, b } } = room;
  const { object } = await settled(room, host.service.spawn('seed'));
  const both = [a.service.remove(object.id), b.service.remove(object.id)];
  room.run(40);
  await Promise.all(both);
  assert.deepEqual(ids(host), []);
  same(room, a, b);

  assert.equal((await settled(room, a.service.spawn('sealed'))).ok, false);
  const { object: sealed } = await settled(room, host.service.spawn('sealed'));
  assert.equal((await settled(room, a.service.remove(sealed.id))).ok, false);
  assert.equal((await settled(room, a.service.remove('gardener'))).ok, false, 'place で置いた物は対象外とする');
  for (const [type, options] of [['none', {}], ['seed', { state: { size: 'x' } }], ['tray', { state: { x: 1 } }], ['seed', { yaw: 'x' }]])
    assert.equal((await settled(room, a.service.spawn(type, options))).ok, false, type);
  assert.deepEqual(ids(host), [sealed.id]);
  same(room, a, b);
});

test('ルールが失敗したら、増減も含めて元に戻す', () => {
  const errors = [], world = new EntityWorld({ onError: (error) => errors.push(error) });
  world.define('seed', { create: () => new Seed() });
  world.add('gardener', new Gardener());
  world.join('p');
  world.perform('p', { id: 'gardener', name: 'plant' });
  const before = world.save(), [seed] = world.objects.filter((object) => object instanceof Seed);
  assert.equal(world.perform('p', { id: 'gardener', name: 'spoil' }).reason, 'object.failed');
  assert.deepEqual(world.save(), before);
  assert.equal(world.object(seed.id), seed);
  assert.equal(seed.state.size, 1);
  assert.throws(() => world.spawn('seed'), /ルールの外/);
  assert.throws(() => world.remove(seed), /ルールの外/);
  assert.equal(errors.length, 1);
});

test('付けた物は親と一緒に動き、外しても見えている位置に残る', async () => {
  const room = connect(fill), { host, screens: { a } } = room;
  const near = (object, x, z) => assert.ok(Math.hypot(object.position.x - x, object.position.z - z) < 1e-9, JSON.stringify(object.position));
  const { object: tray } = await settled(room, a.service.spawn('tray', { position: { x: 5 } }));
  const { object: seed } = await settled(room, a.service.spawn('seed', { position: { x: 6 } }));
  await settled(room, a.service.perform('gardener', 'group', [seed.id, tray.id]));
  assert.equal(seed.parent, tray);
  assert.deepEqual(tray.children, [seed]);
  near(seed, 6, 0);
  await settled(room, host.service.perform(tray.id, 'shift', 2));
  near(seed, 8, 0);
  await settled(room, host.service.perform(tray.id, 'turn', Math.PI / 2));
  near(seed, 7, -1);
  assert.ok(Math.abs(seed.yaw - Math.PI / 2) < 1e-9);
  for (const one of [host, a]) {
    one.frame(); one.frame(1);
    const view = [...one.views].find((v) => v.object.id === seed.id);
    assert.ok(Math.hypot(view.position.x - 7, view.position.z + 1) < 1e-3);
  }
  // 自分自身や子には付けられない
  const errors = console.error; console.error = () => {};
  assert.equal((await settled(room, a.service.perform('gardener', 'group', [tray.id, seed.id]))).reason, 'object.failed');
  console.error = errors;
  // 親を取り除くと、その場に残る
  await settled(room, a.service.remove(tray));
  assert.equal(seed.parent, null);
  near(seed, 7, -1);
  same(room, a);
});

test('手に持った物に付けた物も、手に付いて動く', async () => {
  const room = connect(fill), { host, screens: { a } } = room;
  const { object: tray } = await settled(room, a.service.spawn('tray'));
  const { object: seed } = await settled(room, a.service.spawn('seed', { position: { x: 1 } }));
  await settled(room, a.service.perform('gardener', 'group', [seed.id, tray.id]));
  await settled(room, a.service.perform(tray.id, 'take'));
  a.group.position.x = 10;
  room.run(40);
  a.frame();
  for (const one of [host, a]) assert.ok(Math.abs(one.service.get(seed.id).position.x - 11) < 1e-6);
  const view = [...a.views].find((v) => v.object.id === seed.id);
  assert.ok(Math.abs(view.position.x - 11) < 1e-6);
});

test('複製は付いている物と状態を含み、元の物から独立する', async () => {
  const room = connect(fill), { host, screens: { a } } = room;
  const { object: tray } = await settled(room, host.service.spawn('tray'));
  const { object: seed } = await settled(room, host.service.spawn('seed', { position: { x: 1 }, state: { size: 3 } }));
  await settled(room, a.service.perform('gardener', 'group', [seed.id, tray.id]));
  await settled(room, a.service.perform('gardener', 'copy', tray.id));
  const copied = host.service.get(ids(host).find((id) => id.startsWith('tray') && id !== tray.id));
  const [child] = copied.children;
  assert.deepEqual([child.state.size, { ...child.position }], [3, { x: 1, y: 0, z: 9 }]);
  await settled(room, a.service.perform(child.id, 'grow'));
  assert.deepEqual([child.state.size, seed.state.size], [4, 3]);
  same(room, a);
});

test('増やした物と付いている先を保存・復元し、使えない内容なら何も変えない', async () => {
  const run = (one, promise) => { one.tick(); return promise; };
  const one = createScreen(fill), other = createScreen(fill);
  const { object: tray } = await run(one, one.service.spawn('tray', { position: { x: 2 } }));
  const { object: seed } = await run(one, one.service.spawn('seed', { state: { size: 7 } }));
  await run(one, one.service.perform('gardener', 'group', [seed.id, tray.id]));
  const saved = JSON.parse(JSON.stringify(one.service.save()));
  const { object: extra } = await run(other, other.service.spawn('tray'));

  const before = other.service.save();
  for (const broken of [{}, { ...saved, objects: null }, { ...saved, random: 'x' },
    { ...saved, objects: { ...saved.objects, [seed.id]: { ...saved.objects[seed.id], states: [] } } },
    { ...saved, objects: { ...saved.objects, [tray.id]: { ...saved.objects[tray.id], parent: seed.id } } }]) {
    assert.throws(() => other.service.load(broken), /復元できません/);
    assert.deepEqual(other.service.save(), before);
  }
  other.service.load(saved);
  assert.deepEqual(other.objects(), one.objects());
  assert.equal(other.service.get(extra.id)?.parent ?? null, null);
  assert.equal(other.service.get(seed.id).parent.id, tray.id);
  assert.equal((await run(other, other.service.spawn('seed'))).ok, true, '復元後に増やしても id が重ならない');
});

test('Host が復元した内容は、止まっている部屋の参加者にも届く', async () => {
  const room = connect(fill), { host, screens: { a } } = room;
  const empty = JSON.parse(JSON.stringify(host.service.save()));
  await settled(room, a.service.spawn('seed'));
  host.service.load(empty);
  room.run(40);
  assert.deepEqual(ids(a), []);
  same(room, a);
});

test('種類を後から define しても、届いた物と復元した物が現れる', async () => {
  const room = connect((place) => place('anchor', new Seed()));
  const { host, screens: { a } } = room;
  host.service.define('seed', Seed);
  const { object } = await settled(room, host.service.spawn('seed', { position: { x: 3 } }));
  assert.equal(a.service.get(object.id), undefined);
  const undefine = a.service.define('seed', Seed);
  room.run(5);
  assert.equal(a.service.get(object.id).position.x, 3);
  undefine();
  assert.equal(a.service.get(object.id), undefined);
  assert.ok(ids(a).includes(object.id), '保存する内容には残す');
  a.service.define('seed', Seed);
  assert.equal(a.service.get(object.id).position.x, 3);
});

test('見た目のない物は onChange と onRemove で画面へ反映できる', async () => {
  const log = [];
  const one = createScreen((_place, { service }) => service.define('seed', () => new Seed(), {
    onChange: (seed) => log.push(seed.state.size), onRemove: () => log.push('removed')
  }));
  const run = (promise) => { one.tick(); return promise; };
  const { object } = await run(one.service.spawn('seed'));
  await run(one.service.perform(object, 'grow'));
  await run(one.service.remove(object));
  assert.deepEqual(log, [1, 2, 'removed']);
  assert.throws(() => one.service.define('seed', Seed), /重複/);
});

test('プラグインを外すと、増やした物と種類が消える', async () => {
  const services = {}, host = createPluginHost(services), scene = new THREE.Group();
  const { entities } = Object.assign(services, {
    entities: createEntityService({ hooks: host.hooks, registries: host.registries, scene, player: () => null })
  });
  const spawn = async () => {
    const result = entities.spawn('seed');
    host.hooks.emit('simulation:tick', 1 / 30);
    return result;
  };
  host.use({ id: 'x', setup(context) { context.entities.define('seed', Seed, { view: (seed) => new ObjectView(seed) }); } });
  host.use({ id: 'y', setup(context) { context.entities.define('other', Seed); } });
  const { object } = await spawn();
  assert.equal(scene.children.length, 1);
  host.unload('x');
  assert.equal(scene.children.length, 0);
  assert.equal(entities.get(object.id), undefined);
  assert.equal((await spawn()).ok, false);
});
