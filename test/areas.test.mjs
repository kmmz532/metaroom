import assert from 'node:assert/strict';
import test from 'node:test';
import { createPluginHost } from '../src/plugins.js';
import { createAreas } from '../src/world/areas.js';

const room = { bounds: { minX: -2, maxX: 2, minZ: -3, maxZ: 3 }, camera: { margin: 1 }, colliders: () => ['desk'] };
const hall = { bounds: { minX: 5, maxX: 9, minZ: -1, maxZ: 1 } };

test('今いるエリアの範囲に収める', () => {
  const host = createPluginHost();
  let here = 'room';
  const areas = createAreas(host, { current: () => here });
  host.registries.register('area', 'room', room);
  host.registries.register('area', 'hall', hall);
  const pos = { x: 10, z: -10 };
  areas.clamp(pos, 0.5);
  assert.deepEqual(pos, { x: 1.5, z: -2.5 });
  assert.deepEqual(areas.colliders(), ['desk']);
  here = 'hall';
  assert.deepEqual(areas.colliders(), []);
  areas.clamp(pos, 0);
  assert.deepEqual(pos, { x: 5, z: -1 });
});

test('current を省略すると最初のエリアにいる', () => {
  const host = createPluginHost();
  const areas = createAreas(host);
  assert.equal(areas.current(), null);
  host.registries.register('area', 'room', room);
  assert.equal(areas.currentId(), 'room');
});

test('カメラの範囲は margin だけ広げ、次のエリアへ滑らかに移す', () => {
  const host = createPluginHost();
  let next = 'room';
  const areas = createAreas(host, { current: () => 'room', next: () => next });
  host.registries.register('area', 'room', room);
  host.registries.register('area', 'hall', hall);
  assert.deepEqual({ ...areas.cameraBounds(0.016) }, { minX: -3, maxX: 3, minZ: -4, maxZ: 4 });
  next = 'hall';
  const b = areas.cameraBounds(0.016);
  assert.ok(b.minX > -3 && b.minX < 5);
  for (let i = 0; i < 300; i++) areas.cameraBounds(0.1);
  assert.ok(Math.abs(areas.cameraBounds(0).minX - 5) < 1e-3);
});

test('エリアが変わると area:leave と area:enter を対で知らせる', () => {
  const host = createPluginHost();
  let here = 'room';
  const areas = createAreas(host, { current: () => here });
  host.registries.register('area', 'room', room);
  host.registries.register('area', 'hall', hall);
  const seen = [];
  host.hooks.on('area:enter', (e) => seen.push(['enter', e.id, e.from]));
  host.hooks.on('area:leave', (e) => seen.push(['leave', e.id, e.to]));
  areas.updateVisibility();
  areas.updateVisibility();
  here = 'hall';
  areas.updateVisibility();
  assert.deepEqual(seen, [['enter', 'room', null], ['leave', 'room', 'hall'], ['enter', 'hall', 'room']]);
});
