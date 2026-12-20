import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  APPLE_COUNT,
  clampAppleCount,
  createAppleBasket,
  createAppleEatingAction
} from '../rooms/garden/apple-basket.js';

test('the basket starts with three apples and hides one each time it is consumed', () => {
  const parent = new THREE.Group();
  const basket = createAppleBasket(parent);

  assert.equal(parent.children.length, 1);
  assert.equal(basket.remaining, 3);
  assert.deepEqual(basket.apples.map(apple => apple.visible), [true, true, true]);

  basket.setRemaining(2);
  assert.deepEqual(basket.apples.map(apple => apple.visible), [true, true, false]);
  basket.setRemaining(1);
  assert.deepEqual(basket.apples.map(apple => apple.visible), [true, false, false]);
  basket.setRemaining(0);
  assert.deepEqual(basket.apples.map(apple => apple.visible), [false, false, false]);
  basket.setRemaining(APPLE_COUNT);
  assert.deepEqual(basket.apples.map(apple => apple.visible), [true, true, true]);
  basket.dispose();
  assert.equal(parent.children.length, 0);
});

test('apple count is kept within the three-item range', () => {
  assert.equal(clampAppleCount(-1), 0);
  assert.equal(clampAppleCount(1), 1);
  assert.equal(clampAppleCount(99), 3);
  assert.equal(clampAppleCount(1.5), 3);
});

test('the eating action raises the right hand from the chest to the mouth', () => {
  const actor = new THREE.Group();
  const head = new THREE.Bone();
  head.position.y = 1.5;
  const upper = new THREE.Bone();
  upper.position.set(0.2, 1.2, 0);
  const lower = new THREE.Bone();
  lower.position.set(0.3, 0.9, 0.05);
  const hand = new THREE.Bone();
  hand.position.set(0.3, 0.7, 0.1);
  actor.add(head, upper, lower, hand);
  actor.updateMatrixWorld(true);

  const rig = {
    head: { bone: head },
    rightUpperArm: { bone: upper },
    rightLowerArm: { bone: lower },
    rightHand: hand
  };
  const action = createAppleEatingAction();
  const earlyTarget = action.aim(0, { rig, actor, prone: 0 }).rightTarget.clone();
  const eating = action.aim(0.9, { rig, actor, prone: 0 });
  const headPosition = head.getWorldPosition(new THREE.Vector3());

  assert.ok(eating.weight > 0);
  assert.ok(eating.rightTarget.distanceTo(headPosition) < earlyTarget.distanceTo(headPosition));
  assert.ok(action.duration >= 1.5);
  assert.equal(action.showHands, true);
});
