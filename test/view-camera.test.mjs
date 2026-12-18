import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { avatarPartPosition, createViewCamera, VIEW } from '../src/player/view-camera.js';

test('body framing follows a different avatar and returns to the local avatar after clearing the target', () => {
  const old = globalThis.window;
  globalThis.window = { innerWidth: 1000, innerHeight: 700 };
  try {
    const player = new THREE.Group();
    const camera = new THREE.PerspectiveCamera();
    const view = createViewCamera({ camera, actor: player });
    const companion = new THREE.Group(), headBone = new THREE.Object3D(), hand = new THREE.Object3D();
    companion.position.set(8, 0, 5);
    companion.add(headBone, hand);
    headBone.position.y = 1.45;
    hand.position.set(.3, .8, .05);
    const rig = { head: { bone: headBone }, leftHand: hand };
    const own = { head: new THREE.Vector3(0, 1.5, 0), baseY: 0, height: 1.7 };
    let present = true;
    const target = () => present ? {
      head: companion.position.clone().add(new THREE.Vector3(0, 1.5, 0)), baseY: 0, height: 1.7,
      heading: 0, partPosition: part => avatarPartPosition(rig, 1.7, part)
    } : null;
    view.setMode(VIEW.SECOND);
    view.setBodyTarget(target);
    view.setBodyFrame({ right: 350 });
    view.focusBody('face');
    view.update(own);
    camera.updateMatrixWorld(true);
    const projected = avatarPartPosition(rig, 1.7, 'face').project(camera);
    assert.ok(Math.abs(projected.x + .35) < 1e-6);
    assert.ok(Math.abs(projected.y) < 1e-6);
    assert.ok(camera.position.x > 7 && camera.position.z > 5);
    view.focusBody('leftHand');
    view.update(own);
    camera.updateMatrixWorld(true);
    const projectedHand = avatarPartPosition(rig, 1.7, 'leftHand').project(camera);
    assert.ok(Math.abs(projectedHand.x + .35) < 1e-6);
    assert.ok(Math.abs(projectedHand.y) < 1e-6);
    const before = camera.position.clone();
    companion.position.x += 3;
    view.update(own);
    assert.ok(Math.abs(camera.position.x - before.x - 3) < 1e-6);
    present = false;
    const last = camera.position.clone();
    view.update(own);
    assert.deepEqual(camera.position.toArray(), last.toArray(), 'missing target must not snap to the player');
    view.setBodyFrame(null);
    view.setBodyTarget(null);
    view.setMode(VIEW.THIRD);
    view.update(own);
    assert.ok(Math.abs(camera.position.x) < 3);
    assert.equal(view.isBodyFraming(), false);
    assert.equal(camera.view.enabled, false);
  } finally {
    globalThis.window = old;
  }
});
