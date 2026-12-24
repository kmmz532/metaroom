import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkManifest, createPluginHost } from 'metaroom/plugin-host';
import { EntityWorld } from 'metaroom/world';
import { Counter, COUNTER_MAX } from '../examples/minimal-world/device.js';
import counterPlugin from '../examples/minimal-world/plugin.js';

test('minimal world example uses only the public entry and a valid manifest', () => {
  const source = readFileSync(new URL('../examples/minimal-world/device.js', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from '([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(imports, ['metaroom/world']);
  const manifest = JSON.parse(readFileSync(
    new URL('../examples/minimal-world/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(checkManifest(manifest), { ok: true, problems: [] });

  const world = new EntityWorld();
  const counter = world.add('counter', new Counter());
  world.join('p', { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} });
  const act = name => world.perform('p', { id: 'counter', name });
  for (let i = 0; i < COUNTER_MAX; i++) assert.equal(act('increment').ok, true);
  assert.equal(act('increment').ok, false);
  assert.equal(counter.state.count, COUNTER_MAX);
  assert.equal(act('reset').ok, true);
  assert.equal(counter.state.count, 0);
});

test('release fixture itself imports only public entries', () => {
  const source = readFileSync(new URL(import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from '([^']+)'/g)].map(match => match[1]);
  const internal = imports.filter(name => name.includes('/src/') || name.startsWith('../src'));
  assert.deepEqual(internal, []);
});

test('minimal plugin example places its device through the public context only', () => {
  const source = readFileSync(new URL('../examples/minimal-world/plugin.js', import.meta.url), 'utf8');
  assert.deepEqual([...source.matchAll(/from '([^']+)'/g)].map(match => match[1]), ['./device.js']);
  const world = new EntityWorld();
  const placed = [];
  const host = createPluginHost({ entities: {
    place: (id, object, options) => { placed.push([id, options.label]); world.add(id, object, options); return () => world.unplace(id); },
    define() {}, point() {}
  } });
  host.use(counterPlugin());
  assert.deepEqual(placed, [['example.counter', 'Counter']]);
  world.join('p', { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} });
  world.perform('p', { id: 'example.counter', name: 'increment' });
  assert.equal(host.plugins.get('example.counter').count(), 1);
  host.unload('example.counter');
  assert.equal(world.object('example.counter'), undefined);
});

test('the README installs the same companion versions as this repository', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  const readme = read('../examples/minimal-world/README.md');
  const own = JSON.parse(read('../package.json')).devDependencies;
  for (const name of ['@metaroom/avatar', '@metaroom/p2p']) assert.ok(readme.includes(` ${own[name]}`), name);
  for (const name of ['three', '@pixiv/three-vrm', 'peerjs', 'vite']) assert.ok(readme.includes(` ${name}@${own[name]}`), name);
});
