import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createPluginHost } from '../src/plugins.js';
import { createObjects, defineRoom } from '../src/world/objects.js';
import { WorldObject } from '../src/world/world-object.js';

const setup = () => {
  const host = createPluginHost();
  const parent = new THREE.Group();
  const objects = createObjects(host, { parent });
  const box = (w, h, d) => () => {
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
    mesh.position.y = h / 2;
    g.add(mesh);
    return g;
  };
  host.registries.register('object-type', 'chair', {
    create: box(0.4, 0.8, 0.4),
    traits: { seat: { height: 0.47, face: 180 }, movable: { radius: 0.3 } }
  });
  host.registries.register('object-type', 'desk', { create: box(1, 0.7, 0.6) });
  return { host, parent, objects };
};

test('object identity connects its resources and is invalidated before disposal', () => {
  const { host, objects, parent } = setup();
  let observed;
  host.registries.register('object-trait', 'observe', {
    apply({ instance }) { return () => { observed = instance.active; }; }
  });
  const def = { type: 'chair', collider: true, observe: true };
  const off = host.registries.register('object', 'chair', def);
  const object = objects.get('chair');
  const instance = objects.instance('chair');
  const collider = objects.colliders[0];
  assert.equal(instance.active, true);
  assert.equal(instance.id, 'chair');
  assert.equal(instance.typeId, 'chair');
  for (const resource of [object, collider, objects.seats[0], objects.movable.get('chair'), objects.movable.get('chair').target])
    assert.equal(WorldObject.of(resource), instance);
  assert.equal(WorldObject.of({ ...collider }), instance);
  assert.equal(Object.keys(collider).includes('worldObject'), false);
  assert.equal(WorldObject.of(JSON.parse(JSON.stringify(collider))), undefined);
  off();
  assert.equal(observed, false);
  assert.equal(instance.disposed, true);
  assert.equal(parent.children.length, 0);
  assert.equal(objects.colliders.length, 0);
  const next = host.registries.register('object', 'chair', def);
  assert.notEqual(objects.instance('chair'), instance);
  assert.equal(objects.instance('chair').active, true);
  off();
  assert.equal(objects.ids().length, 1);
  next();
});

test('an old registry disposer cannot remove a directly placed replacement', () => {
  const { host, objects } = setup();
  const off = host.registries.register('object', 'seat', { type: 'chair' });
  const first = objects.instance('seat');
  objects.remove('seat');
  objects.place('seat', { type: 'chair' });
  const next = objects.instance('seat');
  off();
  assert.equal(first.disposed, true);
  assert.equal(objects.instance('seat'), next);
  assert.equal(next.active, true);
});

test('a failing placement notification invalidates the instance and removes all resources', () => {
  const { host, objects, parent } = setup();
  let instance;
  host.hooks.on('object:place', event => {
    instance = event.instance;
    throw new Error('Placement notification failed');
  });
  assert.throws(() => host.registries.register('object', 'chair', { type: 'chair', collider: true }), /Placement notification failed/);
  assert.equal(instance.disposed, true);
  assert.equal(host.registries.of('object').has('chair'), false);
  assert.deepEqual(objects.ids(), []);
  assert.equal(parent.children.length, 0);
  assert.equal(objects.seats.length, 0);
  assert.equal(objects.colliders.length, 0);
  assert.equal(objects.movable.size, 0);
});

test('種類の既定の性質で、座席と持ち運べる物を作る', () => {
  const { host, objects, parent } = setup();
  host.registries.register('object', 'chair-1', { type: 'chair', position: [1, 2], rotation: 90, label: '椅子' });
  assert.equal(parent.children.length, 1);
  const [seat] = objects.seats;
  assert.equal(seat.label, '椅子');
  assert.equal(seat.x, 1);
  assert.equal(seat.wz, 2);
  assert.ok(Math.abs(seat.faceYaw - (Math.PI / 2 + Math.PI)) < 1e-9);
  const item = objects.movable.get('chair-1');
  assert.equal(item.seat, seat);
  assert.equal(item.target, seat);
  assert.equal(item.radius, 0.3);
});

test('collider は物の大きさの箱を作り、top で上に乗れる', () => {
  const { host, objects } = setup();
  host.registries.register('object', 'desk', { type: 'desk', position: [0, 0], collider: { top: true } });
  const [c] = objects.colliders;
  assert.ok(Math.abs(c.maxX - 0.5) < 1e-6 && Math.abs(c.minZ + 0.3) < 1e-6);
  assert.ok(Math.abs(c.topY - 0.7) < 1e-6);
});

test('false で既定の性質を外し、取り消すと片付ける', () => {
  const { host, objects, parent } = setup();
  const off = host.registries.register('object', 'chair-2', { type: 'chair', position: [0, 0], movable: false });
  assert.equal(objects.seats.length, 1);
  assert.equal(objects.movable.size, 0);
  off();
  assert.equal(objects.seats.length, 0);
  assert.equal(parent.children.length, 0);
});

test('プラグインが性質を追加でき、部屋から物を置ける', () => {
  const { host, objects } = setup();
  const inspected = [];
  host.registries.register('object-trait', 'inspect', { apply: ({ id, value }) => inspected.push([id, value]) });
  const room = defineRoom({ id: 'room', objects: { shelf: { type: 'desk', position: [0, 1], inspect: 'shelf' } } });
  const unload = objects.loadRoom(room);
  assert.deepEqual(inspected, [['shelf', 'shelf']]);
  unload();
  assert.deepEqual(objects.ids(), []);
  assert.throws(() => objects.loadRoom(defineRoom({ id: 'x', requires: ['none'] })));
});

test('marker は見た目のない目印として置ける', async () => {
  const THREE = await import('three');
  const { createPluginHost } = await import('../src/plugins.js');
  const { createObjects } = await import('../src/world/objects.js');
  const host = createPluginHost();
  const objects = createObjects(host, { parent: new THREE.Group() });
  objects.place('spot', { type: 'marker', position: [1, 2] });
  assert.equal(objects.get('spot').position.z, 2);
});

test('collider の box はローカル座標の範囲を使う', async () => {
  const host = createPluginHost();
  const objects = createObjects(host, { parent: new THREE.Group() });
  objects.place('crate', { type: 'marker', position: [1, 2], rotation: 90, collider: { box: [-0.5, 0.5, -0.2, 0.2] } });
  const [c] = objects.colliders;
  assert.ok(Math.abs(c.minX - 0.8) < 1e-6 && Math.abs(c.maxX - 1.2) < 1e-6);
  assert.ok(Math.abs(c.minZ - 1.5) < 1e-6 && Math.abs(c.maxZ - 2.5) < 1e-6);
});

test('loadRoom の parent に部屋の物を置く', () => {
  const host = createPluginHost();
  const main = new THREE.Group();
  const hall = new THREE.Group();
  const objects = createObjects(host, { parent: main });
  objects.loadRoom(defineRoom({ id: 'hall', objects: { sign: { type: 'marker', position: [0, 0] } } }), { parent: hall });
  assert.equal(objects.get('sign').parent, hall);
});

test('性質を付けられなかった物と、その部屋の登録を残さない', () => {
  const { host, parent, objects } = setup();
  const room = defineRoom({
    id: 'broken',
    objects: {
      ok: { type: 'chair', position: [0, 0] },
      bad: { type: 'chair', position: [1, 0], missing: true }
    }
  });
  assert.throws(() => objects.loadRoom(room), /missing/);
  assert.equal(parent.children.length, 0);
  assert.equal(objects.seats.length, 0);
  assert.equal(objects.movable.size, 0);
  assert.deepEqual(objects.ids(), []);
  assert.equal(host.registries.of('object').has('bad'), false);
  assert.equal(host.registries.of('room').has('broken'), false);
});

test('フック object:material で、置く物の素材を変えられる', () => {
  const host = createPluginHost();
  const objects = createObjects(host, { parent: new THREE.Group() });
  const shared = new THREE.MeshBasicMaterial();
  host.registries.register('object-type', 'pair', {
    create: () => new THREE.Group().add(new THREE.Mesh(undefined, shared), new THREE.Mesh(undefined, shared))
  });
  host.hooks.filter('object:material', (material, { id }) => (id === 'a' ? material.clone() : material));
  const [one, two] = objects.place('a', { type: 'pair' }).children;
  assert.notEqual(one.material, shared);
  assert.equal(one.material, two.material);
  assert.equal(objects.place('b', { type: 'pair' }).children[0].material, shared);
});

test('部屋自身が空間性質を持ち、旧 areas/rooms フィールドは理由付きで弾く', () => {
  const { host, objects } = setup();
  const bounds = { minX: -2, maxX: 2, minZ: -2, maxZ: 2 };
  const unload = objects.loadRoom(defineRoom({ id: 'hall', bounds, objects: {} }));
  assert.equal(host.registries.of('room').get('hall').bounds, bounds);
  unload();
  assert.throws(() => defineRoom({ id: 'x', areas: {} }), /廃止/);
  assert.throws(() => defineRoom({ id: 'x', rooms: {} }), /廃止/);
});

test('placed colliders reach the player without wiring, and only the current room is checked', () => {
  const { host, objects } = setup();
  const at = (room, list = []) => host.hooks.applyFilters('player:colliders', list, { room });
  const ids = (list) => list.map((collider) => WorldObject.of(collider)?.id ?? null);
  assert.deepEqual(at(null), []);
  const removeLoose = host.registries.register('object', 'loose', { type: 'desk', position: [0, 0], collider: true });
  const room = (id, x) => defineRoom({ id, objects: { [`${id}-desk`]: { type: 'desk', position: [x, 0], collider: true } } });
  const leaveA = objects.loadRoom(room('a', 3));
  objects.loadRoom(room('b', 6));
  assert.deepEqual(ids(at('a')), ['loose', 'a-desk']);
  assert.deepEqual(ids(at('b')), ['loose', 'b-desk']);
  assert.deepEqual(ids(at(null)), ['loose']);
  assert.deepEqual(ids(host.hooks.applyFilters('player:colliders', [])), ['loose']);

  // a room that already returns them, and other colliders, keep a single copy
  const wall = { minX: 0, maxX: 1, minZ: 0, maxZ: 1 };
  assert.deepEqual(ids(at('a', [wall, ...objects.colliders])), [null, 'loose', 'a-desk', 'b-desk']);

  leaveA();
  removeLoose();
  assert.deepEqual(at('a'), []);
});

test('seats and movable colliders reach the player, and follow the object to where it is put', async () => {
  const { createObjectMover } = await import('../src/plugins/object-move/index.js');
  const { host, objects, parent } = setup();
  const hall = new THREE.Group();
  const at = (hook, room) => host.hooks.applyFilters(hook, [], { room });
  objects.loadRoom(defineRoom({ id: 'home', objects: {
    stool: { type: 'chair', position: [0, 0], collider: true },
    sofa: { type: 'desk', position: [2, 2], seat: { height: 0.4 } }
  } }));
  assert.deepEqual(at('player:seats', 'home').map((seat) => seat.id).sort(), ['sofa', 'stool']);
  assert.deepEqual(at('player:seats', 'hall'), []);
  assert.equal(host.hooks.applyFilters('player:seats', objects.seats, { room: 'home' }).length, 2);

  const mover = createObjectMover({
    objects: objects.movable, colliders: objects.colliders, room: { halfW: 4, halfD: 4 }, currentRoom: () => 'home',
    rooms: { hall: { bounds: { minX: 8, maxX: 12, minZ: -2, maxZ: 2 }, group: hall } }, player: () => parent
  });
  assert.equal(mover.apply('stool', [0.1, 0, 0, 'home']), true, 'its own collider does not block a small move');
  const [collider] = at('player:colliders', 'home');
  assert.ok(Math.abs(collider.minX + 0.1) < 1e-6 && Math.abs(collider.maxX - 0.3) < 1e-6);
  assert.equal(mover.apply('stool', [10, 0, 0, 'hall']), true);
  assert.deepEqual(at('player:colliders', 'home'), []);
  assert.ok(Math.abs(at('player:colliders', 'hall')[0].minX - 9.8) < 1e-6);
  assert.deepEqual(at('player:seats', 'hall').map((seat) => [seat.id, seat.x]), [['stool', 10]]);
  objects.get('stool').visible = false; // carried
  assert.deepEqual([...at('player:colliders', 'hall'), ...at('player:seats', 'hall')], []);
  objects.remove('stool');
  objects.remove('sofa');
  assert.deepEqual([...at('player:seats', 'home'), ...at('player:seats', 'hall'), ...objects.colliders], []);
});

test('seat: true and wall: true take the height, facing and wall surface from the shapes', () => {
  const host = createPluginHost();
  const objects = createObjects(host, { parent: new THREE.Scene() });
  const box = (w, h, d, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
    mesh.position.set(x, y, z);
    return mesh;
  };
  const type = (name, ...parts) => host.registries.register('object-type', name, {
    create: () => new THREE.Group().add(...parts.map((part) => box(...part)))
  });
  type('chair', [0.5, 0.52, 0.5, 0, 0.26, 0], [0.5, 0.5, 0.05, 0, 0.77, 0.22]);
  type('wall', [4, 3, 0.2, 0, 1.5, 0]);
  type('poster', [0.6, 0.8, 0.02, 0, 0, 0]);
  objects.place('chair', { type: 'chair', position: [1, 2], rotation: 90, seat: true });
  assert.ok(Math.abs(objects.seats[0].seatY - 0.52) < 1e-6);
  assert.ok(Math.cos(objects.seats[0].faceYaw - Math.PI * 1.5) > 1 - 1e-9);
  objects.place('wall', { type: 'wall', position: [0, -3] });
  const poster = objects.place('poster', { type: 'poster', position: [0, 1.5, -2.5], wall: true });
  assert.ok(Math.abs(poster.position.z - (-2.9 + 0.004 + 0.01)) < 1e-6);
});
