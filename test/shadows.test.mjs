import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createShadows } from '../src/plugins/shaders/shadows.js';

function setup(light) {
  const scene = new THREE.Scene();
  scene.add(light);
  const context = { render: { scene, renderer: { shadowMap: {} } }, player: { group: new THREE.Group() } };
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

test('影の描画距離の変更を次の描画で反映し、影の画像は上限まで大きくする', () => {
  const light = new THREE.DirectionalLight();
  const scene = new THREE.Scene();
  scene.add(light);
  let range = 6;
  const context = { render: { scene, renderer: { shadowMap: {} } }, player: { group: new THREE.Group() } };
  const shadows = createShadows(context, { ambient: 1, direct: 1, size: 1024, blur: 1, range: () => range });
  for (const [value, size] of [[6, 1024], [12, 2048], [48, 4096], [6, 1024]]) {
    range = value;
    let disposed = false;
    const changed = light.shadow.mapSize.x !== size;
    light.shadow.map = { dispose: () => { disposed = true; } };
    shadows.render(() => {});
    assert.deepEqual([light.shadow.camera.right, light.shadow.camera.top, light.shadow.mapSize.x], [value, value, size]);
    assert.equal(disposed, changed);
    // 範囲の端の地面も、影のカメラの奥行きに収まる
    shadows.render(() => {
      scene.updateMatrixWorld();
      light.shadow.updateMatrices(light);
      for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const point = new THREE.Vector3(x, 0, z).multiplyScalar(value * 0.95).project(light.shadow.camera);
        assert.ok(Math.abs(point.z) < 1);
      }
    });
  }
});

test('頭より上の天井・屋根・梁は影を作らず、上の階へ上がると作る', (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const player = { group: new THREE.Group() };
  const scene = new THREE.Scene().add(new THREE.DirectionalLight());
  const slab = (size, y) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial());
    mesh.position.y = y;
    scene.add(mesh);
    return mesh;
  };
  const [ceiling, table, beam, roof] = [slab([6, 0.2, 6], 2.8), slab([3, 0.1, 3], 0.7), slab([6, 0.2, 0.2], 2.5), slab([6, 0.1, 3], 2.8)];
  roof.rotation.x = 0.25;
  const leaves = slab([2.5, 2.5, 2.5], 4);
  const rafters = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 3), new THREE.MeshStandardMaterial(), 2);
  [0, 1].forEach((x) => rafters.setMatrixAt(x, new THREE.Matrix4().setPosition(x, 2.6, 0)));
  scene.add(rafters);
  const renderer = { shadowMap: {}, capabilities: {} };
  const shadows = createShadows({ render: { renderer, scene }, player }, { ambient: 1, direct: 1, size: 64, blur: 1 });
  shadows.render(() => {});
  assert.deepEqual([ceiling, table, beam, roof, leaves, rafters].map((mesh) => mesh.castShadow), [false, true, false, false, true, false]);
  player.group.position.y = 2.9;
  now = 5000;
  shadows.render(() => {});
  assert.equal(ceiling.castShadow, true);
});
