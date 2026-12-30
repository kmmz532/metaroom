import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createLiveBatches } from '../src/live-batch.js';
import { createMeshRay } from '../src/mesh-ray.js';
import { createLightBudget } from '../src/plugins/lightweight/index.js';

const lit = (light) => light.layers.test(new THREE.Layers());

test('点光源は、画面に効く近い物から決めた数だけ計算し、数は動いても変わらない', () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  const lights = [0, 10, 20, 30, 40].map((z) => {
    const light = new THREE.PointLight(0xffffff, 5, 6);
    light.position.z = -z;
    scene.add(light);
    return light;
  });
  const budget = createLightBudget({ scene, max: 2 });
  const chosen = () => { camera.updateMatrixWorld(); budget.update(camera); return lights.map((light, k) => (lit(light) && light.visible ? k : -1)).filter((k) => k >= 0); };
  assert.deepEqual(chosen(), [0, 1]);
  camera.position.z = -31;
  assert.deepEqual(chosen(), [3, 4]);
  lights[4].intensity = 0;
  assert.equal(chosen().length, 2, '消えた光源があっても、数を保つ');
  lights[3].visible = false;
  assert.equal(chosen().includes(3), false);
  budget.dispose();
  assert.ok(lights.every(lit));
});

test('画像を使う材質も、同じ画像なら色の違う物を1つにまとめ、画像の位置を残す', () => {
  const root = new THREE.Group(), map = new THREE.Texture(), other = new THREE.Texture();
  const box = (color, image) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color, map: image }));
    root.add(mesh);
    return mesh;
  };
  box(0xff0000, map); box(0x00ff00, map); box(0x0000ff, map); box(0xff0000, other);
  const batches = createLiveBatches({ root });
  assert.deepEqual(batches.stats(), { batches: 1, sources: 3 });
  const merged = root.children.find(({ userData }) => userData.liveBatch);
  assert.deepEqual(Object.keys(merged.geometry.attributes).sort(), ['color', 'normal', 'position', 'uv']);
  assert.equal(merged.material.map, map);
  batches.dispose();
});

test('まとめた後も、光線は元の部品に1度だけ当たる', () => {
  const root = new THREE.Group();
  const parts = [0, 2, 4].map((x) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    mesh.position.x = x;
    root.add(mesh);
    return mesh;
  });
  const batches = createLiveBatches({ root });
  const [from, down] = [new THREE.Vector3(2.1, 5, 0.3), new THREE.Vector3(0, -1, 0)];
  for (const ray of [new THREE.Raycaster(from, down), createMeshRay(from, down)]) {
    const tops = ray.intersectObject(root, true).filter(({ face }) => face.normal.y > 0);
    assert.deepEqual(tops.map(({ object }) => object), [parts[1]]);
  }
  batches.dispose();
});
