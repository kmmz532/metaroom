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
