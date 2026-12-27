// 制作者が書き間違えやすい所を、黙って無視せず知らせるか（制作者試験で見つかったもの）
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createPluginHost } from '../src/plugins.js';
import portal, { createPortals } from '../src/plugins/portal/index.js';
import multiplayer from '../src/plugins/multiplayer/index.js';
import { Holdable } from '../src/plugins/objects/holdable.js';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { EntityWorld } from '../src/world/entity/entity-world.js';
import { createPlayerInteraction } from '../src/player/player-interaction.js';
import { resolveContainer } from '../src/ui/container.js';
import { createScreen } from './support/entity-room.mjs';

class Box extends EntityObject {
  static actions = { lift: { reach: Infinity }, drop: { reach: Infinity }, broken: { reach: Infinity } };
  lift() { this.position = [1, 2, 3]; }
  drop() { this.position = new THREE.Vector3(4, 0, 5); }
  broken() { this.position = { x: 1, z: 1 }; }
}

test('位置は配列・{ x, y, z }・Vector3 のどれでも置け、読めない値はエラーになる', async () => {
  const { service, tick } = createScreen();
  const at = (id) => ({ ...service.get(id).position });
  service.place('array', new Box(), { position: [4.7, 1.3, 0] });
  service.place('object', new Box(), { position: { x: 4.7, z: 2 } });
  service.place('vector', new Box(), { position: new THREE.Vector3(1, 2, 3) });
  service.place('omitted', new Box());
  assert.deepEqual(at('array'), { x: 4.7, y: 1.3, z: 0 });
  assert.deepEqual(at('object'), { x: 4.7, y: 0, z: 2 });
  assert.deepEqual(at('vector'), { x: 1, y: 2, z: 3 });
  assert.deepEqual(at('omitted'), { x: 0, y: 0, z: 0 });
  for (const position of [[1, 2], [1, 2, 'x'], {}, 5, null, { x: Number.NaN }])
    assert.throws(() => service.place('bad', new Box(), { position }), /bad: position は/);

  service.define('box', Box);
  const spawned = service.spawn('box', { position: [1, 0, 2] });
  tick();
  assert.deepEqual({ ...(await spawned).object.position }, { x: 1, y: 0, z: 2 });
  await assert.rejects(service.spawn('box', { position: [1] }), /position は/);
});

test('規則の中の位置の代入も同じ書き方で、軸が足りなければ変更しない', () => {
  const errors = [];
  const world = new EntityWorld({ onError: (error) => errors.push(error.message) });
  const box = world.add('box', new Box());
  world.join('p', { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} });
  const act = (name) => world.perform('p', { id: 'box', name });
  assert.equal(act('lift').ok, true);
  assert.deepEqual({ ...box.position }, { x: 1, y: 2, z: 3 });
  assert.equal(act('drop').ok, true);
  assert.deepEqual({ ...box.position }, { x: 4, y: 0, z: 5 });
  assert.equal(act('broken').ok, false);
  assert.deepEqual({ ...box.position }, { x: 4, y: 0, z: 5 });
  assert.match(errors[0], /position は/);
});

test('components の書き間違いと、知らない項目を知らせる', () => {
  const { service } = createScreen();
  class StaticPart extends EntityObject { static components = { hold: new Holdable() }; }
  class ClassPart extends EntityObject { components = { hold: Holdable }; }
  class ListPart extends EntityObject { components = [new Holdable()]; }
  for (const Wrong of [StaticPart, ClassPart, ListPart])
    assert.throws(() => service.place('can', new Wrong()), /can: components には、作った部品を名前付きで/);
  assert.throws(() => service.place('box', new Box(), { pos: [1, 2, 3] }), /知らない項目 pos/);
  assert.throws(() => service.define('box', Box, { onchange() {} }), /知らない項目 onchange/);
});

test('出入口の書き忘れと、登録の順番の間違いを知らせる', () => {
  const player = { group: { position: new THREE.Vector3(), rotation: { y: 0 } } };
  const good = { id: 'door', rooms: ['a', 'b'], anchor: [0, 1, 0.5], destination: () => ({ x: 0, z: 1 }) };
  const portals = createPortals({ room: 'a', player });
  assert.throws(() => portals.add({}), /id（文字列）/);
  assert.throws(() => portals.add({ ...good, rooms: ['a'] }), /rooms/);
  assert.throws(() => portals.add({ ...good, anchor: undefined }), /anchor/);
  assert.throws(() => portals.add({ ...good, anchor: [0, 1] }), /anchor/);
  assert.throws(() => portals.add({ ...good, destination: { x: 0, z: 1 } }), /destination/);
  portals.add(good);
  assert.equal(portals.nearby(), good);
  assert.throws(() => createPluginHost({}).use(portal()), /createPlayer の後/);
});

test('portal は、最初の部屋・姿勢・視点を createPlayer から受け取る', () => {
  const sitState = { active: true };
  let yaw = 0;
  const player = {
    group: { position: new THREE.Vector3(), rotation: { y: 0 } }, sitState, firstPerson: () => false,
    view: { state: { yaw: 0 }, setYaw: (value) => { yaw = value; } },
    movement: { isProne: () => false, jump: { active: false } }, gait: { advance() {} }
  };
  const host = createPluginHost({ player });
  host.use(portal({ portals: [{
    id: 'door', rooms: ['a', 'b'], anchor: { x: 0, z: 0.5 }, teleport: true,
    destination: () => ({ x: 9, z: 0 }), facing: () => 1.5, verb: '通る', name: (from) => `${from}から見た名前`
  }] }));
  host.registries.register('room', 'a', { bounds: { minX: -1, maxX: 1, minZ: -1, maxZ: 1 } });
  const portals = host.plugins.get('portal');
  assert.equal(portals.room(), 'a');
  assert.equal(portals.use('door'), false);
  sitState.active = false;
  assert.equal(host.registries.of('interactable').get('portal').action().name, 'aから見た名前');
  assert.equal(portals.use('door'), true);
  portals.controller.update(0.05);
  assert.equal(portals.room(), 'b');
  assert.equal(player.group.position.x, 9);
  assert.equal(yaw, 1.5);
});

test('案内のボタンは、HTML になければ作り、外すときに取り除く', () => {
  const node = (id) => {
    const classes = new Set();
    return { id, attributes: new Set(['hidden']), removed: false,
      classList: { add: (name) => classes.add(name), contains: (name) => classes.has(name) },
      addEventListener() {}, removeEventListener() {}, replaceChildren() {},
      removeAttribute(name) { this.attributes.delete(name); }, remove() { this.removed = true; } };
  };
  const written = node('btn-sit-sub'), made = [];
  const span = () => ({ setAttribute() {}, append() {} });
  const previous = globalThis.document;
  globalThis.document = { getElementById: (id) => (id === written.id ? written : null), createElement: span };
  try {
    const host = createPluginHost({});
    const interaction = createPlayerInteraction({
      host, hooks: host.hooks, t: (key) => key, bindings: { sit: 'KeyX' }, group: new THREE.Group(), sitState: {}, seats: () => [],
      isBlocked: () => false, addButton: (spec) => { made.push(spec); return made.element = node(spec.id); }
    });
    assert.deepEqual(made.map(({ area, id }) => ({ area, id })), [{ area: 'action', id: 'btn-action' }]);
    assert.equal(made.element.classList.contains('hidden'), true);
    assert.equal(written.attributes.has('hidden'), false);
    interaction.dispose();
    assert.equal(made.element.removed, true);
    assert.equal(written.removed, false);
  } finally { globalThis.document = previous; }
});

test('標準のプラグインは、登録するだけで文言が入る', () => {
  assert.ok(multiplayer().lang.ja_jp['multiplayer.button']);
});

test('持った物は足元か指定した高さに置かれ、退出した人の物も空中に残らない', () => {
  const put = (part, finish) => {
    class Can extends EntityObject { components = { part }; }
    const world = new EntityWorld();
    const can = world.add('can', new Can());
    world.join('p', { position: { x: 0, y: 0.25, z: 0 }, yaw: 0, points: { rightHand: { x: 0.3, y: 1, z: 0.4 } } });
    assert.equal(world.perform('p', { id: 'can', name: 'pickUp' }).ok, true);
    world.step();
    assert.equal(can.position.y, 1);
    finish(world);
    assert.equal(can.component(Holdable).state.heldBy, null);
    return { ...can.position };
  };
  const down = (world) => assert.equal(world.perform('p', { id: 'can', name: 'putDown' }).ok, true);
  const leave = (world) => world.leave('p');
  for (const finish of [down, leave]) {
    assert.deepEqual(put(new Holdable(), finish), { x: 0.3, y: 0.25, z: 0.4 });
    assert.equal(put(new Holdable({ surface: ({ x }) => x + 0.45 }), finish).y, 0.75);
    assert.equal(put(new Holdable({ surface: null }), finish).y, 1);
  }
});

test('描画先は id か要素で選べ、既定の要素だけは無ければ作る', () => {
  const node = (id) => {
    const names = new Set();
    return { id, names, removed: false, append() {}, remove() { this.removed = true; },
      classList: { add: (name) => names.add(name), remove: (name) => names.delete(name), contains: (name) => names.has(name) } };
  };
  const mine = node('my-room'), added = [];
  const doc = { getElementById: (id) => (id === 'my-room' ? mine : null), createElement: () => node(''),
    body: { ...node('body'), prepend: (element) => added.push(element) } };
  for (const container of ['my-room', mine]) {
    const chosen = resolveContainer(container, doc);
    assert.equal(chosen.element, mine);
    assert.equal(mine.names.has('metaroom-canvas'), true);
    chosen.dispose();
    assert.equal(mine.names.size, 0);
    assert.equal(mine.removed, false);
  }
  assert.throws(() => resolveContainer('typo', doc), /container には.*typo$/);
  assert.throws(() => resolveContainer('later', { ...doc, readyState: 'loading' }), /より後に書いた要素/);
  assert.throws(() => resolveContainer(undefined, { body: null, write() {} }), /<body> の中/);
  const early = { ...doc, body: null, write(html) { assert.equal(html, '<body>'); this.body = doc.body; } };
  assert.equal(resolveContainer(undefined, early).element.id, 'canvas-container');
  added.length = 0;
  const made = resolveContainer(undefined, doc);
  assert.deepEqual(added, [made.element]);
  assert.equal(made.element.id, 'canvas-container');
  made.dispose();
  assert.equal(made.element.removed, true);
});
