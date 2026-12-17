import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createShadows } from '../src/plugins/shaders/shadows.js';

function setup(light) {
  const scene = new THREE.Scene();
  scene.add(light);
  const context = { scene, renderer: { shadowMap: {} }, player: { group: new THREE.Group() } };
  return { scene, shadows: createShadows(context, { ambient: 1, direct: 2, size: 1024, blur: 1 }) };
}

test('VRM の素材は影を作り、独自のシェーダー・半透明・輪郭線・対象外の素材は作らない', () => {
  const { scene, shadows } = setup(new THREE.DirectionalLight());
  const add = (material, values = {}) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), Object.assign(material, values));
    scene.add(mesh);
    return mesh;
  };
  const casting = [
    add(new THREE.MeshLambertMaterial()),
    add(new THREE.MeshStandardMaterial()),
    add(new THREE.ShaderMaterial(), { isMToonMaterial: true })
  ];
  const others = [
    add(new THREE.ShaderMaterial()),
    add(new THREE.MeshBasicMaterial()),
    add(new THREE.MeshLambertMaterial(), { transparent: true }),
    add(new THREE.ShaderMaterial(), { isMToonMaterial: true, isOutline: true }),
    add(new THREE.MeshLambertMaterial(), { userData: { castShadow: false } })
  ];
  shadows.render(() => {});
  assert.deepEqual(casting.map((mesh) => mesh.castShadow), [true, true, true]);
  assert.deepEqual(others.map((mesh) => mesh.castShadow), [false, false, false, false, false]);
});

test('描画する間だけライトを強め、shadowIntensity があればその強さを使う', () => {
  for (const [intensity, shadowIntensity, expected] of [
    [0.75, undefined, 1.5],
    [0, undefined, 0],
    [0, 1, 2]
  ]) {
    const light = new THREE.DirectionalLight(0xffffff, intensity);
    if (shadowIntensity !== undefined) light.userData.shadowIntensity = shadowIntensity;
    const { shadows } = setup(light);
    let during;
    shadows.render(() => {
      during = [light.intensity, light.castShadow];
    });
    assert.deepEqual(during, [expected, true]);
    assert.deepEqual([light.intensity, light.castShadow], [intensity, false]);
  }
});
