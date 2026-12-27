import assert from 'node:assert/strict';
import test from 'node:test';
import { ShaderChunk } from 'three';
import { reflectAmbientOnMetal } from '../src/metal-ambient.js';

test('使用中のThree.jsのシェーダーに、金属への環境光の反射を1度だけ加える', () => {
  const lines = () => ShaderChunk.lights_physical_pars_fragment.split('BRDF_Lambert( max( material.specularColor').length - 1;
  assert.equal(lines(), 0);
  assert.equal(reflectAmbientOnMetal(), true);
  assert.equal(reflectAmbientOnMetal(), true);
  assert.equal(lines(), 1);
});
