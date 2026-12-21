import assert from 'node:assert/strict';
import test from 'node:test';
import { checkManifest, satisfiesApiRange } from '../src/plugin-manifest.js';

test('api range: caret, comparators, exact, malformed', () => {
  assert.equal(satisfiesApiRange('2.0.0', '^2.0.0'), true);
  assert.equal(satisfiesApiRange('2.3.1', '^2.0.0'), true);
  assert.equal(satisfiesApiRange('3.0.0', '^2.0.0'), false);
  assert.equal(satisfiesApiRange('1.9.9', '^2.0.0'), false);
  assert.equal(satisfiesApiRange('2.0.0', '>=1.5.0 <3.0.0'), true);
  assert.equal(satisfiesApiRange('2.0.0', '2.0.0'), true);
  assert.equal(satisfiesApiRange('2.0.0', 'latest'), false);
  assert.equal(satisfiesApiRange('unknown', '^2.0.0'), false);
});

test('manifest check reports every problem before code runs', () => {
  const good = { id: 'example.room', version: '1.2.0',
    requires: { metaroomApi: '^2.0.0', plugins: ['example.inventory'] } };
  assert.deepEqual(checkManifest(good, { pluginIds: ['example.inventory'] }),
    { ok: true, problems: [] });
  assert.deepEqual(checkManifest(good, { pluginIds: [] }).problems,
    ['missing-plugin:example.inventory']);
  assert.equal(checkManifest({ ...good, requires: { metaroomApi: '^3.0.0' } }).ok, false);
  assert.deepEqual(checkManifest({ id: '', version: 'x' }).problems,
    ['invalid-id', 'invalid-version']);
  assert.equal(checkManifest(null).ok, false);
  assert.equal(checkManifest({ id: 'a.b', version: '0.1.0' }).ok, true);
});

import { createPluginHost } from '../src/plugins.js';

test('host checks a plugin manifest before running setup', () => {
  const host = createPluginHost();
  let ran = false;
  const incompatible = {
    id: 'example.counter', requires: [],
    manifest: { id: 'example.counter', version: '1.0.0', requires: { metaroomApi: '^3.0.0' } },
    setup: () => { ran = true; }
  };
  assert.throws(() => host.use(incompatible), /api-version-mismatch/);
  assert.equal(ran, false); // setup never ran
  assert.equal(host.plugins.has('example.counter'), false);

  const compatible = {
    id: 'example.counter', requires: [],
    manifest: { id: 'example.counter', version: '1.0.0', requires: { metaroomApi: '^2.0.0' } },
    setup: () => ({ count: () => 0 })
  };
  host.use(compatible);
  assert.equal(host.plugins.get('example.counter').count(), 0);
});

test('host diagnostics list plugins, manifests and registration counts', () => {
  const host = createPluginHost();
  host.use({ id: 'plain', requires: [], setup: () => ({}) });
  host.use({
    id: 'example.counter', requires: ['plain'],
    manifest: { id: 'example.counter', version: '1.0.0', requires: { metaroomApi: '^2.0.0' } },
    setup: (context) => { context.hooks.on('frame', () => {}); return {}; }
  });
  const rows = host.diagnostics();
  assert.deepEqual(rows.map(row => row.id), ['plain', 'example.counter']);
  assert.equal(rows[0].manifestVersion, null);
  assert.equal(rows[1].manifestVersion, '1.0.0');
  assert.equal(rows[1].apiRange, '^2.0.0');
  assert.deepEqual(rows[1].requires, ['plain']);
  assert.ok(rows[1].registrations >= 1);
});

test('collider height audit reports unspecified heights without blocking registration', () => {
  const host = createPluginHost({});
  host.colliders.add({ id: 'wall', fullHeight: true });
  host.colliders.add({ id: 'guard' });
  assert.deepEqual(host.colliderHeightAudit(), { total: 2, unspecified: 1, ids: ['guard'] });
});
