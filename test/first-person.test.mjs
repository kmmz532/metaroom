import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createFirstPersonArms } from '../src/avatar/first-person.js';

function armAvatar() {
  const root = new THREE.Group();
  const arm = new THREE.Bone();
  const elbow = new THREE.Bone();
  elbow.position.x = 1;
  arm.add(elbow);
  const geometry = new THREE.BoxGeometry();
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) weights[i * 4] = 1;
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  mesh.receiveShadow = true;
  mesh.add(arm);
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([arm, elbow]));
  return { root, mesh, avatar: { root, vrm: null, bones: { rightUpperArm: { bone: arm }, rightLowerArm: { bone: elbow } } } };
}

test('腕の見本は、1人称で描くときと同じ形・材質を持つ', () => {
  const { mesh, avatar } = armAvatar();
  const arms = createFirstPersonArms(avatar);
  const [sample] = arms.samples().children;
  assert.equal(sample.isSkinnedMesh, true);
  assert.equal(sample.receiveShadow, true);
  const { geometry, material } = mesh;
  arms.render(() => {
    assert.equal(mesh.geometry, sample.geometry);
    assert.equal(mesh.material, sample.material);
  }, ['right']);
  assert.equal(mesh.geometry, geometry);
  assert.equal(mesh.material, material);
});

test('アバターがないときの見本は空とする', () => {
  assert.equal(createFirstPersonArms({ root: null }).samples().children.length, 0);
});
