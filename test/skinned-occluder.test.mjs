import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createSkinnedOccluder, isSkinnedOccluder } from '../src/plugins/screen/skinned-occluder.js';

// 高さ2 mの棒。下半分は根元の骨、上半分は中央（高さ1 m）の骨に従う
function rod(bindMode) {
  const geometry = new THREE.BoxGeometry(0.2, 2, 0.2, 1, 4, 1).translate(0, 1, 0);
  const { position } = geometry.attributes;
  const indices = [];
  const weights = [];
  for (let i = 0; i < position.count; i++) {
    indices.push(0, position.getY(i) >= 1 ? 1 : 0, 0, 0);
    weights.push(position.getY(i) >= 1 ? 0 : 1, position.getY(i) >= 1 ? 1 : 0, 0, 0);
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const base = new THREE.Bone();
  const joint = new THREE.Bone();
  joint.position.y = 1;
  base.add(joint);
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.bindMode = bindMode;
  const root = new THREE.Group();
  if (bindMode === THREE.AttachedBindMode) mesh.add(base);
  else root.add(base);
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([base, joint]));
  return { root, mesh, joint };
}
const ray = (x, y) => new THREE.Ray(new THREE.Vector3(x, y, 5), new THREE.Vector3(0, 0, -1));

for (const [name, mode] of [['attached', THREE.AttachedBindMode], ['detached', THREE.DetachedBindMode]]) {
  test(`今の骨の姿勢で遮るかを調べる（${name}）`, () => {
    const { root, mesh, joint } = rod(mode);
    assert.equal(isSkinnedOccluder(mesh), true);
    const straight = createSkinnedOccluder([mesh]);
    assert.equal(straight(ray(0, 1.8), 10), true);
    assert.equal(straight(ray(0.8, 1), 10), false);
    joint.rotation.z = -Math.PI / 2; // 上半分を +x へ倒す
    root.updateMatrixWorld(true);
    const bent = createSkinnedOccluder([mesh]);
    assert.equal(bent(ray(0, 1.8), 10), false);
    assert.equal(bent(ray(0.8, 1), 10), true);
    assert.equal(bent(ray(0, 0.4), 10), true);
  });
}

test('移動した体を追い、far より奥の体は遮らない', () => {
  const { root, mesh } = rod(THREE.AttachedBindMode);
  root.position.x = 3;
  root.scale.setScalar(0.5);
  root.updateMatrixWorld(true);
  const blocks = createSkinnedOccluder([mesh]);
  assert.equal(blocks(ray(0, 0.5), 10), false);
  assert.equal(blocks(ray(3, 0.5), 10), true);
  assert.equal(blocks(ray(3, 0.5), 4.5), false);
});
