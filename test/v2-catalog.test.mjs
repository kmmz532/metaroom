import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogMarkdown, collectCatalog } from '../scripts/v2-catalog.mjs';

test('V2-02 catalog counts current code, hooks, shared state and exports', () => {
  const catalog = collectCatalog('.');
  assert.ok(catalog.areas.find((area) => area.area === 'src').files > 0);
  assert.ok(catalog.hooks.find((hook) => hook.name === 'frame').uses > 0);
  // registry:<kind> names are generated dynamically; isKnownHook covers them.
  assert.deepEqual(
    catalog.hooks.filter((hook) => !hook.known).map((hook) => hook.name),
    [],
  );
  assert.ok(catalog.shared.value > 0);
  assert.ok(catalog.exports.includes('./plugin-host'));
  assert.match(catalogMarkdown(catalog), /## Hook一覧/);
});
