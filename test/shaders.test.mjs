import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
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

test('標準の素材に GLSL を重ねて加え、元の素材は変えない', () => {
  const shaders = createShaders();
  const base = new THREE.MeshLambertMaterial({ color: 0xff0000 });
  const time = { value: 1 };
  const one = shaders.extend(base, 'a', {
    vertex: 'void extendVertex(inout vec3 position) {}',
    fragment: 'void extendFragment(inout vec4 color) { color.r = 0.0; }',
    uniforms: { time }
  });
  const two = shaders.extend(one, 'b', { fragment: 'void extendFragment(inout vec4 color) { color.g = 0.0; }' });
  const { vertexShader, fragmentShader } = THREE.ShaderLib.lambert;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  two.onBeforeCompile(shader, null);
  assert.equal(shader.uniforms.time, time);
  assert.match(shader.vertexShader, /extendVertex1\(transformed\);/);
  assert.match(
    shader.fragmentShader,
    /#include <opaque_fragment>\s+extendFragment1\(gl_FragColor\);\s+extendFragment2\(gl_FragColor\);/
  );
  assert.notEqual(one.customProgramCacheKey(), two.customProgramCacheKey());
  assert.ok(two.color.equals(base.color));
  assert.throws(() =>
    shaders
      .extend(new THREE.ShaderMaterial(), 'a', { fragment: 'x' })
      .onBeforeCompile({ fragmentShader: '', uniforms: {} }, null)
  );
});
