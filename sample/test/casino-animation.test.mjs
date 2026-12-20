import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  createCasinoAnimations,
  createCasinoLoungeAction,
  createCasinoReachAction
} from '../rooms/ai-test-room/casino-animation.js';

test('casino reach motion follows its timed path and eases its hand weight', () => {
  const action = createCasinoReachAction({
    duration: 1.2,
    releaseAt: 0.78,
    path: [
      [0, [0, 1, 0]],
      [0.5, [1, 2, 3]],
      [1, [2, 3, 4]]
    ]
  });

  const middle = action.aim(0.6);
  assert.ok(middle.rightTarget.isVector3);
  assert.deepEqual(middle.rightTarget.toArray(), [1, 2, 3]);
  assert.ok(middle.weight > 0);
  assert.ok(action.grip(0.5) > 0);
  assert.equal(action.aim(1.2).weight, 0);
  assert.ok(action.grip(1.2) <= 0.001);
});

test('casino reach action safely falls back when a remote path is invalid', () => {
  const action = createCasinoReachAction({
    target: [4, 1.2, -6],
    path: [[0, [Number.NaN, 1, 0]], ['bad', [1, 2, 3]]]
  });
  const pose = action.aim(0.4);
  assert.ok(pose.rightTarget instanceof THREE.Vector3);
  assert.deepEqual(pose.rightTarget.toArray(), [4, 1.2, -6]);
});

test('VIP lounge action returns finite joint rotations without changing the seated legs', () => {
  const action = createCasinoLoungeAction();
  const pose = action.joints(0.8);
  assert.ok(pose.spine instanceof THREE.Quaternion);
  assert.ok(pose.chest instanceof THREE.Quaternion);
  assert.ok(pose.leftUpperArm instanceof THREE.Quaternion);
  assert.ok(pose.rightUpperArm instanceof THREE.Quaternion);
  assert.equal('leftUpperLeg' in pose, false);
  assert.ok(Object.values(pose).every(rotation =>
    rotation.toArray().every(Number.isFinite)
  ));
});

test('casino actions register shared resolvers and play the local definition', () => {
  const definitions = new Map();
  const played = [];
  const player = {
    playEmote(id, definition, params) {
      played.push({ id, definition, params });
    }
  };
  const animations = createCasinoAnimations({
    register: (id, factory) => definitions.set(id, factory),
    player
  });
  const params = {
    duration: 1,
    path: [[0, [1, 1, 1]], [1, [2, 1, 1]]]
  };

  assert.equal(animations.play('slotPull', params), true);
  assert.equal(played.length, 1);
  assert.equal(played[0].id, 'ai-casino-slot-pull');
  assert.equal(played[0].params, params);
  assert.equal(typeof definitions.get('ai-casino-slot-pull'), 'function');

  const remote = definitions.get('ai-casino-slot-pull')(params);
  assert.deepEqual(
    remote.aim(0.5).rightTarget.toArray(),
    played[0].definition.aim(0.5).rightTarget.toArray()
  );
  assert.equal(animations.play('unknown', {}), false);
});
