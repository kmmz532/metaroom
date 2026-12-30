import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { PORTAL_VIEWS } from '../portal-views.js';

test('every picture used by a portal is listed and has been taken', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  const used = [read('../world-gates.js'), read('../rooms/ai-test-room/index.js'), read('../rooms/lobby/portals.js'), read('../rooms/garden/portals.js'), read('../rooms/fambia-factory/portals.js')]
    .flatMap(source => [...source.matchAll(/view: '([^']+)'/g)].map(([, name]) => name));
  assert.ok(used.length >= 6);
  assert.deepEqual([...new Set(used)].sort(), Object.keys(PORTAL_VIEWS).sort());
  for (const name of Object.keys(PORTAL_VIEWS)) {
    const [folder, file] = name.split('/');
    assert.ok(existsSync(new URL(`../rooms/${folder}/assets/${file}.webp`, import.meta.url)), name);
  }
});
