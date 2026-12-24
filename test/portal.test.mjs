import assert from 'node:assert/strict';
import test from 'node:test';
import { createPortals } from '../src/plugins/portal/index.js';
import { createHooks } from '../src/plugins.js';

const vec = (x = 0, y = 0, z = 0) => ({ x, y, z, clone: () => vec(x, y, z) });
const setup = (extra = {}) => {
  const player = { position: vec(0, 0, 0), rotation: { y: 0 } };
  const hooks = createHooks();
  const portals = createPortals({
    room: 'room',
    player: { group: player, radius: 0.2 },
    hooks,
    portals: [
      { id: 'door', rooms: ['room', 'hall'], anchor: { x: 0, z: 0.5 }, destination: (from) => (from === 'room' ? { x: 0, z: 1 } : { x: 0, z: 0 }), ...extra }
    ]
  });
  return { player, hooks, portals };
};

test('近くの出入口を通ると、もう一方の部屋へ移る', () => {
  const { portals, hooks } = setup();
  const entered = [];
  hooks.on('portal:enter', (e) => entered.push(e));
  assert.equal(portals.nearby().id, 'door');
  assert.ok(portals.use());
  for (let i = 0; i < 100 && portals.isUsing(); i++) portals.controller.update(0.05);
  assert.equal(portals.room(), 'hall');
  assert.deepEqual(entered, [{ id: 'door', from: 'room', to: 'hall' }]);
});

test('遠い・ほかの部屋の出入口は使えない', () => {
  const { portals, player } = setup();
  player.position.z = -2;
  assert.equal(portals.nearby(), null);
  player.position.z = 0;
  portals.setRoom('other');
  assert.equal(portals.use('door'), false);
});

test('prepare が終わるまで歩き出さず、finish が終わるまで使用中とする', () => {
  let ready = false;
  let closed = false;
  const { portals, player } = setup({ prepare: () => ready, finish: () => closed });
  portals.use('door');
  portals.controller.update(0.1);
  assert.equal(player.position.z, 0);
  ready = true;
  for (let i = 0; i < 100; i++) portals.controller.update(0.05);
  assert.equal(portals.room(), 'hall');
  assert.ok(portals.isUsing());
  closed = true;
  portals.controller.update(0.05);
  assert.equal(portals.isUsing(), false);
});

test('通っている途中で取り除いた出入口は、通り終えた後に使えない', () => {
  const { portals } = setup();
  const remove = portals.add({
    id: 'gate',
    rooms: ['room', 'yard'],
    anchor: { x: 0, z: 0.1 },
    destination: (from) => ({ x: 0, z: from === 'room' ? 0.5 : 0 })
  });
  assert.ok(portals.use('gate'));
  remove();
  for (let i = 0; i < 100 && portals.isUsing(); i++) portals.controller.update(0.05);
  assert.equal(portals.room(), 'yard');
  assert.deepEqual(portals.list().map((p) => p.id), ['door']);
  assert.equal(portals.canUse('gate'), false);
});

test('portal approach defaults to 2.5m and uses an explicit per-portal range', () => {
  const short = setup();
  short.player.position.z = -3;
  assert.equal(short.portals.approachable(), null);
  const long = setup({ approachRange: 4 });
  long.player.position.z = -3;
  assert.equal(long.portals.approachable().id, 'door');
});

test('destinationRef は Destination 登録から到着位置と向きを解決する', async () => {
  const { createDestinationRegistry } = await import('../src/world/destination.js');
  const destinations = createDestinationRegistry();
  destinations.register({ worldId: 'w', roomId: 'hall', spawnId: 'gate:door' },
    () => ({ position: [3, 0, 4], yaw: 1.5 }));
  const player = { position: vec(0, 0, 0), rotation: { y: 0 } };
  const portals = createPortals({
    room: 'room', player: { group: player }, destinations,
    view: { setYaw: (yaw) => { player.yaw = yaw; } },
    portals: [{
      id: 'door', rooms: ['room', 'hall'], anchor: { x: 0, z: 0.5 }, teleport: true,
      destinationRef: () => ({ worldId: 'w', roomId: 'hall', spawnId: 'gate:door' })
    }]
  });
  assert.ok(portals.use('door'));
  portals.controller.update(0.05);
  assert.equal(portals.room(), 'hall');
  assert.deepEqual([player.position.x, player.position.z, player.rotation.y, player.yaw], [3, 4, 1.5, 1.5]);
});

test('destinationRef が解決できないとその場に留まり portal:failed を通知する', () => {
  const player = { position: vec(0, 0, 0), rotation: { y: 0 } };
  const hooks = createHooks();
  const failed = [];
  hooks.on('portal:failed', (e) => failed.push(e));
  const portals = createPortals({
    room: 'room', player: { group: player }, hooks,
    portals: [{
      id: 'door', rooms: ['room', 'hall'], anchor: { x: 0, z: 0.5 }, teleport: true,
      destinationRef: () => ({ worldId: 'w', roomId: 'hall', spawnId: 'missing' })
    }]
  });
  assert.ok(portals.use('door'));
  portals.controller.update(0.05);
  assert.equal(portals.room(), 'room');
  assert.deepEqual([player.position.x, player.position.z], [0, 0]);
  assert.equal(portals.isUsing(), false);
  assert.deepEqual(failed, [{ id: 'door', from: 'room', to: 'hall', code: 'no-destination-registry' }]);
});

test('演出や移動先の指定が失敗しても、その場で操作できる状態に戻る', (t) => {
  t.mock.method(console, 'error', () => {});
  const broken = () => { throw new Error('broken'); };
  for (const [extra, code] of [
    [{ prepare: broken }, 'transition-failed'],
    [{ destination: broken }, 'transition-failed'],
    [{ teleport: true, facing: broken }, 'transition-failed'],
    [{ destination: () => ({ x: Number.NaN, z: 0 }) }, 'invalid-arrival']
  ]) {
    const { portals, player, hooks } = setup(extra);
    const failed = [];
    hooks.on('portal:failed', (e) => failed.push(e.code));
    assert.ok(portals.use('door'));
    portals.controller.update(0.05);
    assert.deepEqual(failed, [code]);
    assert.deepEqual([portals.isUsing(), portals.room(), player.position.x, player.position.z], [false, 'room', 0, 0]);
    assert.equal(portals.canUse('door'), true);
  }
  // 着いた後の演出の失敗は、移動の失敗ではない
  const { portals, hooks } = setup({ finish: broken });
  hooks.on('portal:failed', () => assert.fail('already arrived'));
  portals.use('door');
  for (let i = 0; i < 100 && portals.isUsing(); i++) portals.controller.update(0.05);
  assert.deepEqual([portals.isUsing(), portals.room()], [false, 'hall']);
});
