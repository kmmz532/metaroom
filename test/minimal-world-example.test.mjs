import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkManifest } from '../src/plugin-manifest.js';
import { counterAction, createCounterRuntime, COUNTER_ID } from '../examples/minimal-world/device.js';

test('minimal world example uses only the public entry and a valid manifest', () => {
  const source = readFileSync(new URL('../examples/minimal-world/device.js', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from '([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(imports, ['metaroom/world']);
  const manifest = JSON.parse(readFileSync(
    new URL('../examples/minimal-world/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(checkManifest(manifest), { ok: true, problems: [] });

  const runtime = createCounterRuntime();
  for (let i = 0; i < 11; i++) counterAction(runtime, 'increment');
  assert.equal(runtime.read(COUNTER_ID).state.count, 10);
  counterAction(runtime, 'reset');
  assert.equal(runtime.read(COUNTER_ID).state.count, 0);
});
