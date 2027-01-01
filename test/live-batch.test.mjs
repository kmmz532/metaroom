import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createLiveBatches } from '../src/live-batch.js';

function setup(count = 4) {
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial();
  const meshes = Array.from({ length: count }, (_, i) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    mesh.position.set(i * 2, 0, 1);
    root.add(mesh);
    return mesh;
  });
  return { root, material, meshes };
}
// 描画される物の、場面での範囲
function drawnBounds(root) {
  root.updateMatrixWorld(true);
  const drawn = [];
  root.traverseVisible((mesh) => {
    if (!mesh.isMesh || !mesh.layers.test(new THREE.Layers())) return;
    drawn.push(new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position).applyMatrix4(mesh.matrixWorld));
  });
  return drawn;
}
const union = (boxes) => boxes.reduce((all, box) => all.union(box), new THREE.Box3());

test('同じ材質の物を1つにまとめ、描く範囲は変わらない', () => {
  const { root } = setup();
  const before = union(drawnBounds(root));
  const batches = createLiveBatches({ root });
  assert.deepEqual(batches.stats(), { batches: 1, sources: 4 });
  const after = drawnBounds(root);
  assert.equal(after.length, 1);
  assert.deepEqual(after[0], before);
  batches.dispose();
  assert.equal(drawnBounds(root).length, 4);
  assert.equal(root.children.length, 4);
});

test('deferred では、進めるまでまとめず、途中で変化した物を今の位置で扱う', () => {
  const { root, meshes } = setup(250);
  const batches = createLiveBatches({ root, deferred: true });
  assert.deepEqual(batches.stats(), { batches: 0, sources: 0 });
  const steps = batches.steps();
  steps.next();
  meshes[0].visible = false;
  meshes[1].position.y = 5;
  let count = 1;
  while (!steps.next().done) count++;
  assert.ok(count > 10, String(count));
  const before = batches.stats();
  assert.equal(before.sources, 249);
  assert.equal(union(drawnBounds(root)).max.y, 5.5);
  batches.update();
  assert.deepEqual(batches.stats(), before);
});

for (const [name, change] of Object.entries({
  移動: (mesh) => mesh.position.setY(3),
  回転: (mesh) => { mesh.rotation.z = 1; },
  拡大: (mesh) => mesh.scale.setScalar(2),
  材質の差し替え: (mesh) => { mesh.material = new THREE.MeshBasicMaterial(); },
  形の差し替え: (mesh) => { mesh.geometry = new THREE.SphereGeometry(1); },
  頂点の書き換え: (mesh) => { mesh.geometry.attributes.position.needsUpdate = true; }
})) {
  test(`${name}があった物だけを、まとめから外して描く`, () => {
    const { root, meshes } = setup();
    const batches = createLiveBatches({ root });
    change(meshes[1]);
    batches.update();
    assert.deepEqual(batches.stats(), { batches: 1, sources: 3 });
    const expected = setup();
    change(expected.meshes[1]);
    const drawn = drawnBounds(root);
    assert.equal(drawn.length, 2);
    const whole = union(drawnBounds(expected.root));
    assert.ok(union(drawn).min.distanceTo(whole.min) < 1e-6 && union(drawn).max.distanceTo(whole.max) < 1e-6);
  });
}

test('隠した物と取り除いた物は描かない', () => {
  const { root, meshes } = setup();
  const batches = createLiveBatches({ root });
  meshes[3].visible = false;
  meshes[2].removeFromParent();
  batches.update();
  assert.deepEqual(batches.stats(), { batches: 1, sources: 2 });
  assert.equal(union(drawnBounds(root)).max.x, 2.5);
});

test('親が動く・隠れると、まとめた物も従う', () => {
  const { root: group } = setup();
  const root = new THREE.Group();
  root.add(group);
  const batches = createLiveBatches({ root });
  group.position.y = 5;
  batches.update();
  assert.equal(union(drawnBounds(root)).min.y, 4.5);
  group.visible = false;
  batches.update();
  assert.equal(drawnBounds(root).length, 0);
});

test('半透明・裏返し・除外した物は、まとめない', () => {
  const { root, meshes } = setup(8);
  meshes[0].material = new THREE.MeshStandardMaterial({ transparent: true });
  meshes[1].scale.x = -1;
  const batches = createLiveBatches({ root, cell: 8, exclude: [meshes[2]] });
  assert.deepEqual(batches.stats(), { batches: 1, sources: 5 });
});

test('頂点の多い組は cell ごと、少ない組はその4倍の範囲でまとめる', () => {
  const dense = setup(8); // x = 0〜14
  const geometry = new THREE.SphereGeometry(0.5, 32, 32);
  for (const mesh of dense.meshes) mesh.geometry = geometry;
  assert.deepEqual(createLiveBatches({ root: dense.root, cell: 8 }).stats(), { batches: 2, sources: 8 });

  const few = setup(8);
  few.meshes[7].position.x = 40;
  assert.deepEqual(createLiveBatches({ root: few.root, cell: 8 }).stats(), { batches: 1, sources: 7 });
});

test('色だけが違う材質を1つにまとめ、色を頂点に残す', () => {
  const { root, meshes } = setup();
  const colors = [0xff0000, 0x00ff00, 0x0000ff, 0xffffff];
  meshes.forEach((mesh, i) => { mesh.material = new THREE.MeshStandardMaterial({ color: colors[i] }); });
  const batches = createLiveBatches({ root });
  assert.deepEqual(batches.stats(), { batches: 1, sources: 4 });
  const batch = root.children.find(({ userData }) => userData.liveBatch);
  const { color } = batch.geometry.attributes;
  colors.forEach((value, i) => assert.equal(new THREE.Color().fromBufferAttribute(color, i * 24).getHex(), value));
  assert.equal(batch.material.color.getHex(), 0xffffff);

  // 色が変わった材質の物は、元の材質で描く
  meshes[0].material.color.set(0x123456);
  batches.update();
  assert.deepEqual(batches.stats(), { batches: 1, sources: 3 });
  assert.equal(meshes[0].layers.mask, 1);
});

test('粗さや発光が違う材質は、まとめない', () => {
  const { root, meshes } = setup();
  meshes[0].material = new THREE.MeshStandardMaterial({ roughness: 0.1 });
  meshes[1].material = new THREE.MeshStandardMaterial({ emissive: 0xff0000 });
  assert.deepEqual(createLiveBatches({ root }).stats(), { batches: 1, sources: 2 });
});

test('入れ子をまたいでまとめ、親が動くとその中だけでまとめ直す', () => {
  const { root, meshes } = setup(5);
  const arm = new THREE.Group();
  arm.position.x = 1;
  root.add(arm);
  arm.add(meshes[3], meshes[4]);
  const batches = createLiveBatches({ root });
  assert.deepEqual(batches.stats(), { batches: 1, sources: 5 });
  arm.position.y = 4;
  batches.update();
  assert.deepEqual(batches.stats(), { batches: 2, sources: 5 });
  assert.equal(union(drawnBounds(root)).max.y, 4.5);
  arm.position.y = 6; // 以後の動きには、分け直さずに従う
  const current = arm.children.find(({ userData }) => userData.liveBatch);
  batches.update();
  assert.equal(arm.children.includes(current), true);
  assert.equal(union(drawnBounds(root)).max.y, 6.5);
  arm.visible = false;
  assert.equal(union(drawnBounds(root)).max.y, 0.5);
});

test('カメラから遠いまとまりも、8フレーム以内に変化を反映する', () => {
  const { root, meshes } = setup();
  const batches = createLiveBatches({ root });
  const camera = new THREE.PerspectiveCamera();
  camera.position.x = 100;
  camera.updateMatrixWorld();
  batches.update(camera);
  meshes[0].position.y = 3;
  for (let i = 0; i < 8; i++) batches.update(camera);
  assert.equal(batches.stats().sources, 3);
  camera.position.x = 0;
  camera.updateMatrixWorld();
  meshes[1].position.y = 3;
  batches.update(camera); // 近ければすぐに反映する
  assert.equal(batches.stats().sources, 2);
});

test('動いている間に少しずつまとめても、部品の位置がずれない', () => {
  const scene = new THREE.Scene(), vehicle = new THREE.Group(), material = new THREE.MeshStandardMaterial();
  scene.add(vehicle);
  for (const castShadow of [false, true]) for (let i = 0; i < 2; i++) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    Object.assign(part, { castShadow });
    part.position.x = i * 2;
    vehicle.add(part);
  }
  const batches = createLiveBatches({ root: vehicle, cell: 1000, deferred: true });
  for (const _ of batches.steps()) vehicle.position.x += 5; // 影の有無ごとに、1区切りずつまとめる
  const merged = vehicle.children.filter(({ userData }) => userData.liveBatch);
  assert.equal(merged.length, 2);
  for (const { geometry } of merged) {
    geometry.computeBoundingBox();
    assert.ok(Math.abs(geometry.boundingBox.min.x + 0.5) < 1e-6);
  }
  batches.dispose();
});

test('材質のシェーダーの用意が済むまで、元の物を描き続ける', () => {
  const { root } = setup();
  const samples = [], ticket = { ready: false };
  const batches = createLiveBatches({ root, deferred: true, prepare: (sample) => { samples.push(sample); return ticket; } });
  const steps = batches.steps();
  for (let i = 0; i < 5; i++) assert.equal(steps.next().value, 'wait');
  assert.equal(drawnBounds(root).length, 4);
  assert.equal(samples.length, 1);
  assert.equal(samples[0].material.vertexColors, true);
  ticket.ready = true;
  while (!steps.next().done);
  assert.equal(drawnBounds(root).length, 1);
  assert.equal(root.children.find(({ userData }) => userData.liveBatch).material, samples[0].material);
});

test('遅れて届いた部品は、もう一度 steps() を進めるとまとまる', () => {
  const root = new THREE.Group(), material = new THREE.MeshStandardMaterial();
  const add = () => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material); root.add(mesh); return mesh; };
  add(); add();
  const batches = createLiveBatches({ root, deferred: true, prepare: () => ({ ready: false }) });
  for (const step of batches.steps({ waits: false })) assert.notEqual(step, 'wait', '描く前は、材質の用意を待たない');
  assert.deepEqual(batches.stats(), { batches: 1, sources: 2 });
  add(); add();
  const kept = add();
  for (const _ of batches.steps({ exclude: [kept], waits: false }));
  assert.deepEqual(batches.stats(), { batches: 2, sources: 4 });
  assert.equal(kept.layers.mask, 1);
  batches.dispose();
});
