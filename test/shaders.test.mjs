import assert from 'node:assert/strict';
import test from 'node:test';
import { createPluginHost } from '../src/plugins.js';
import { createShaders } from '../src/shaders.js';

test('登録先 → ファイル → 既定の順に、頂点と断片を別々に引く', () => {
  const host = createPluginHost();
  const files = { 'gate/swirl': { fragment: 'file-frag' } };
  const shaders = createShaders({ files, registries: host.registries, hooks: host.hooks });
  const defaults = { vertex: 'code-vert', fragment: 'code-frag' };
  assert.deepEqual(shaders.source('gate/swirl', defaults), { vertex: 'code-vert', fragment: 'file-frag' });
  host.registries.register('shader', 'gate/swirl', { vertex: 'plugin-vert' });
  assert.deepEqual(shaders.source('gate/swirl', defaults), { vertex: 'plugin-vert', fragment: 'file-frag' });
});

test('フック shader:source で書き換えられる', () => {
  const host = createPluginHost();
  const shaders = createShaders({ registries: host.registries, hooks: host.hooks });
  host.hooks.filter('shader:source', (src, name) => ({ ...src, fragment: `${name}!` }));
  assert.equal(shaders.source('x', { fragment: 'a' }).fragment, 'x!');
});
