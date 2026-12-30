import assert from 'node:assert/strict';
import test from 'node:test';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { EntityWorld } from '../src/world/entity/entity-world.js';

class Box extends EntityObject {}

test('置かれていない EntityObject の setRoom は、指定を黙って捨てずに断る', () => {
  const box = new Box();
  assert.throws(() => box.setRoom('hall'), /置かれていない/);
  const world = new EntityWorld();
  world.add('box', box, { room: 'hall' });
  assert.equal(box.room, 'hall');
});

test('部屋を決めていない物は、付いた先の部屋に属する。別の部屋の物には付かない', async () => {
  const { Carrier } = await import('../src/plugins/objects/holdable.js');
  class Boat extends EntityObject {
    components = { cargo: new Carrier({ size: [4, 2, 4] }) };
    static actions = { load: { reach: Infinity }, cross: { reach: Infinity } };
    load() { for (const id of ['free', 'other']) Carrier.load(this.world.object(id)); }
    cross() { this.room = 'island'; }
  }
  const world = new EntityWorld(), boat = new Boat(), [free, other, base] = [new Box(), new Box(), new Box()];
  world.add('boat', boat, { room: 'harbor' });
  world.add('base', base, {});
  world.add('free', free, {});
  world.add('other', other, { room: 'attic' });
  world.join('p', { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {}, room: 'harbor' });
  assert.equal(world.perform('p', { id: 'boat', name: 'load' }).ok, true);
  assert.deepEqual([free.parent, free.room, other.parent], [boat, 'harbor', null]);
  assert.equal(world.perform('p', { id: 'boat', name: 'cross' }).ok, true);
  assert.deepEqual([free.room, base.room], ['island', null]);
});

test('持っている人が別の部屋へ移ると、持っている物も移る', () => {
  class Lamp extends EntityObject {
    static actions = { take: { reach: Infinity } };
    take(player) { this.follow(player.point('rightHand')); }
  }
  const world = new EntityWorld(), lamp = new Lamp(), free = new Lamp();
  world.add('lamp', lamp, { room: 'harbor' });
  world.add('free', free, {});
  const pose = (room) => ({ position: { x: 0, y: 0, z: 0 }, yaw: 0, points: { rightHand: { x: 0, y: 1, z: 0 } }, room });
  world.join('p', pose('harbor'));
  for (const id of ['lamp', 'free']) assert.equal(world.perform('p', { id, name: 'take' }).ok, true);
  world.join('p', pose('island'));
  world.step();
  assert.deepEqual([lamp.room, free.room], ['island', null]);
});

test('乗っている物が別の部屋へ移ると、乗っている人の部屋も変わり、物は見えたまま動く', async () => {
  const THREE = await import('three');
  const { createHooks, createRegistries } = await import('../src/plugins.js');
  const { createRooms } = await import('../src/world/areas.js');
  const { createEntityService } = await import('../src/world/entity/entity-service.js');
  const { ObjectView } = await import('../src/world/entity/object-view.js');
  class Boat extends EntityObject {
    static actions = { cross: { label: '渡る', reach: Infinity } };
    cross() { this.room = 'island'; }
  }
  const hooks = createHooks(), registries = createRegistries(hooks), scene = new THREE.Scene(), group = new THREE.Group();
  const rooms = createRooms({ hooks, registries });
  registries.register('room', 'harbor', {});
  registries.register('room', 'island', { group: new THREE.Group() });
  let part = null;
  const player = { group, rooms, movement: { ridePart: () => part } };
  const service = createEntityService({ hooks, registries, scene, player: () => player });
  const boat = new Boat(), view = new ObjectView(boat);
  service.place('boat', boat, { room: 'harbor', view });
  const shown = () => { let at = view; while (at && at.visible) at = at.parent; return at === null; };
  const step = () => { hooks.emit('simulation:tick', 0.04, { interrupted: false }); hooks.emit('player:before-update', 0.02); hooks.emit('frame', 0.02); };
  const cross = service.perform(boat, 'cross');
  step(); step();
  assert.equal((await cross).ok, true);
  assert.deepEqual([rooms.currentId(), shown()], ['harbor', false], '乗っていない人は残る');
  part = view;
  step();
  assert.deepEqual([rooms.currentId(), shown()], ['island', true]);
  assert.throws(() => rooms.enter('nowhere'), /nowhere/);
});
