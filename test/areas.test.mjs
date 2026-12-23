import assert from 'node:assert/strict';
import test from 'node:test';
import { createPluginHost } from '../src/plugins.js';
import { createRooms } from '../src/world/areas.js';

const room = { bounds: { minX: -2, maxX: 2, minZ: -3, maxZ: 3 }, camera: { margin: 1 }, colliders: () => ['desk'] };
const hall = { bounds: { minX: 5, maxX: 9, minZ: -1, maxZ: 1 } };

test('今いる部屋の範囲に収める', () => {
  const host = createPluginHost();
  let here = 'room';
  const rooms = createRooms(host, { current: () => here });
  host.registries.register('room', 'room', room);
  host.registries.register('room', 'hall', hall);
  const pos = { x: 10, z: -10 };
  rooms.clamp(pos, 0.5);
  assert.deepEqual(pos, { x: 1.5, z: -2.5 });
  assert.deepEqual(rooms.colliders(), ['desk']);
  here = 'hall';
  assert.deepEqual(rooms.colliders(), []);
  rooms.clamp(pos, 0);
  assert.deepEqual(pos, { x: 5, z: -1 });
});

test('current を省略すると最初の部屋にいる', () => {
  const host = createPluginHost();
  const rooms = createRooms(host);
  assert.equal(rooms.current(), null);
  host.registries.register('room', 'room', room);
  assert.equal(rooms.currentId(), 'room');
});

test('カメラの範囲は margin だけ広げ、次の部屋へ滑らかに移す', () => {
  const host = createPluginHost();
  let next = 'room';
  const rooms = createRooms(host, { current: () => 'room', next: () => next });
  host.registries.register('room', 'room', room);
  host.registries.register('room', 'hall', hall);
  assert.deepEqual({ ...rooms.cameraBounds(0.016) }, { minX: -3, maxX: 3, minZ: -4, maxZ: 4 });
  next = 'hall';
  const b = rooms.cameraBounds(0.016);
  assert.ok(b.minX > -3 && b.minX < 5);
  for (let i = 0; i < 300; i++) rooms.cameraBounds(0.1);
  assert.ok(Math.abs(rooms.cameraBounds(0).minX - 5) < 1e-3);
});

test('部屋が変わると room:leave と room:enter を対で知らせる', () => {
  const host = createPluginHost();
  let here = 'room';
  const rooms = createRooms(host, { current: () => here });
  host.registries.register('room', 'room', room);
  host.registries.register('room', 'hall', hall);
  const seen = [];
  host.hooks.on('room:enter', (e) => seen.push(['enter', e.id, e.from]));
  host.hooks.on('room:leave', (e) => seen.push(['leave', e.id, e.to]));
  rooms.updateVisibility();
  rooms.updateVisibility();
  here = 'hall';
  rooms.updateVisibility();
  assert.deepEqual(seen, [['enter', 'room', null], ['leave', 'room', 'hall'], ['enter', 'hall', 'room']]);
});
