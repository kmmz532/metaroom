import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { HEAD_PITCH_UP, headLookToward } from '../src/avatar/pose.js';

const DEG = Math.PI / 180;
const avatar = (headY) => {
  const actor = new THREE.Group(), bone = new THREE.Object3D();
  bone.position.y = headY;
  actor.add(bone);
  actor.updateMatrixWorld(true);
  return [{ head: { bone } }, actor];
};

test('間近に立つ相手の顔を見ても、顔が上を向かない', () => {
  const [rig, actor] = avatar(1.3);
  for (const z of [0.05, 0.3, 1, 3]) {
    const same = headLookToward(rig, actor, new THREE.Vector3(0, 1.38, z));
    assert.ok(Math.abs(same.pitch) < DEG, `同じ背の高さ、${z} m`);
    const taller = headLookToward(rig, actor, new THREE.Vector3(0, 1.53, z));
    assert.ok(taller.pitch <= 0 && taller.pitch > -12 * DEG, `15 cm高い相手、${z} m: ${taller.pitch / DEG}`);
  }
  assert.equal(headLookToward(rig, actor, new THREE.Vector3(0, 5, 0.3)).pitch, -HEAD_PITCH_UP);
  assert.ok(Math.abs(headLookToward(rig, actor, new THREE.Vector3(1, 1.38, 0)).yaw - 70 * DEG) < 1e-9);
});
