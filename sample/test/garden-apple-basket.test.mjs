import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createHandItem, resolveFace, resolvePalm } from 'metaroom/avatar/hand-item.js';
import { reachHand, twistToPalm } from 'metaroom/avatar/pose.js';
import {
  APPLE_COUNT,
  clampAppleCount,
  createAppleBasket,
  AppleBasket,
  createAppleEatingAction,
  createApplePickupAction,
  createAppleReturnAction,
  createAppleHoldingAction,
  createAppleBasketAiGame
} from '../rooms/garden/apple-basket.js';
import { createRoom } from '../../test/support/entity-room.mjs';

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

test('taking the last apple at the same time gives it to one person, and nobody loses count', () => {
  const { host, screens: { a, b }, run, leave } = createRoom((place) => place('apples', new AppleBasket()), { guests: ['a', 'b'] });
  const all = (remaining, holders) => {
    run(30);
    for (const one of [host, b]) assert.deepEqual({ ...one.state('apples') }, { remaining, holders });
  };
  host.service.perform('apples', 'feedCompanion');
  host.service.perform('apples', 'feedCompanion');
  all(1, []);
  a.service.perform('apples', 'take');
  b.service.perform('apples', 'take');
  all(0, ['a']);
  assert.deepEqual(b.notices, ['object.unavailable']);
  host.service.perform('apples', 'refill');
  b.service.perform('apples', 'take');
  all(2, ['a', 'b']);
  b.service.perform('apples', 'eat');
  b.service.perform('apples', 'eat');
  all(2, ['a']);
  leave('a');
  all(3, []);
});

test('apple count is kept within the three-item range', () => {
  assert.equal(clampAppleCount(-1), 0);
  assert.equal(clampAppleCount(1), 1);
  assert.equal(clampAppleCount(99), 3);
  assert.equal(clampAppleCount(1.5), 3);
});

test('apple face and hand landmarks scale with each avatar rig', () => {
  const makeRig = (headY, neckY, elbowY, wristY) => {
    const actor = new THREE.Group();
    const neck = new THREE.Bone();
    neck.position.y = neckY;
    const head = new THREE.Bone();
    head.position.y = headY;
    const elbow = new THREE.Bone();
    elbow.position.set(0.2, elbowY, 0);
    const wrist = new THREE.Bone();
    wrist.position.set(0.25, wristY, 0.08);
    actor.add(neck, head, elbow, wrist);
    actor.updateMatrixWorld(true);
    return { actor, rig: { neck: { bone: neck }, head: { bone: head }, rightLowerArm: { bone: elbow }, rightHand: wrist } };
  };
  const small = makeRig(1.35, 1.25, 0.85, 0.72);
  const tall = makeRig(1.85, 1.68, 1.15, 0.92);
  const smallMouth = resolveFace(small.rig, small.actor, 1.4)?.mouth;
  const tallMouth = resolveFace(tall.rig, tall.actor, 1.9)?.mouth;
  const smallHand = resolvePalm(small.rig);
  const tallHand = resolvePalm(tall.rig);

  assert.ok(smallMouth && tallMouth);
  assert.ok(tallMouth.y > smallMouth.y, 'mouth landmark follows the model head height');
  assert.ok(tallHand.offset > smallHand.offset, 'held prop offset follows forearm length');
  assert.ok(smallHand.offset < 0.1 && tallHand.offset < 0.1, 'apple stays close to the palm instead of extending far past the wrist');

  const broken = makeRig(1.5, 1.4, 0.9, 0.7);
  broken.rig.rightHand.position.x = Number.NaN;
  broken.actor.updateMatrixWorld(true);
  assert.equal(resolvePalm(broken.rig), null, 'invalid bone coordinates are rejected');
  assert.ok(smallMouth.distanceTo(small.rig.head.bone.getWorldPosition(new THREE.Vector3())) > 0);
});

test('held apple placement follows the finger direction instead of the forearm', () => {
  const actor = new THREE.Group();
  const elbow = new THREE.Bone();
  const hand = new THREE.Bone();
  elbow.position.set(0, 0.4, 0);
  hand.position.set(0, 0.2, 0);
  const index = new THREE.Bone();
  const middle = new THREE.Bone();
  index.position.set(0.08, 0, 0);
  middle.position.set(0.06, 0.01, 0);
  hand.add(index, middle);
  actor.add(elbow, hand);
  actor.updateMatrixWorld(true);
  const landmark = resolvePalm({
    rightLowerArm: { bone: elbow },
    rightHand: hand,
    rightFingers: [
      { finger: 'index', segment: 0, bone: index },
      { finger: 'middle', segment: 0, bone: middle }
    ]
  });
  assert.ok(landmark);
  assert.ok(landmark.direction.x > 0.9, 'apple is offset toward the fingers');
  assert.ok(landmark.offset >= 0.025 && landmark.offset <= 0.09);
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
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial());
  face.morphTargetDictionary = { A: 0 };
  face.morphTargetInfluences = [0];
  actor.add(face);
  const action = createAppleEatingAction();
  const earlyTarget = action.aim(0, { rig, actor, prone: 0 }).rightTarget.clone();
  const eating = action.aim(0.9, { rig, actor, prone: 0 });
  const eatingTarget = eating.rightTarget.clone();
  const headPosition = head.getWorldPosition(new THREE.Vector3());

  assert.ok(eating.weight > 0);
  action.facePose(0.9, { actor });
  assert.ok(face.morphTargetInfluences[0] > 0, 'mouth morph opens for the bite');
  const firstChewAmount = face.morphTargetInfluences[0];
  action.facePose(1.08, { actor });
  const nextChewAmount = face.morphTargetInfluences[0];
  assert.notEqual(nextChewAmount, firstChewAmount, 'mouth morph changes with the chewing rhythm');
  assert.ok(eating.rightTarget.distanceTo(headPosition) < earlyTarget.distanceTo(headPosition));
  assert.ok(eating.rightTarget.z > 0, 'wrist stays forward of the mouth so the apple is not centered inside the face');
  assert.ok([eating.rightTarget.x, eating.rightTarget.y, eating.rightTarget.z].every(Number.isFinite));
  assert.ok(action.duration >= 2);
  const heldApple = hand.children.find(child => child.name === 'garden-held-apple');
  assert.ok(heldApple?.visible);
  const fruit = heldApple.children[0];
  const biteMark = heldApple.children.find(child => child.geometry?.type === 'SphereGeometry' && child !== fruit && child.position.z > 0.05);
  assert.ok(biteMark?.visible);
  assert.ok(fruit.scale.x < 1);
  const lateTarget = action.aim(2.2, { rig, actor, prone: 0 }).rightTarget;
  action.facePose(2.2, { actor });
  assert.ok(lateTarget.distanceTo(earlyTarget) < eatingTarget.distanceTo(earlyTarget));
  assert.equal(heldApple.visible, false);
  assert.equal(face.morphTargetInfluences[0], 0, 'mouth morph returns to its original value');
  assert.equal(action.showHands, true);
});


test('the apple meets the lips in front of the face even when the head bone faces backwards', () => {
  const actor = new THREE.Group();
  actor.rotation.y = 0.7;
  const bone = (parent, x, y, z = 0) => {
    const object = new THREE.Bone();
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  };
  const head = bone(actor, 0, 1.05);
  head.rotation.y = Math.PI; // VRM 0 models face their own -Z
  const upper = bone(actor, -0.11, 0.96);
  const lower = bone(upper, -0.02, -0.18);
  const hand = bone(lower, -0.02, -0.15);
  const finger = bone(hand, 0, -0.055);
  // The face surface is 0.16 m in front of the head bone; the "a" shape moves only the lips.
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.3, 0.16, 0.01, 1.1, 0.16, -0.01, 1.1, 0.16], 3));
  geometry.morphAttributes.position = [new THREE.Float32BufferAttribute([0, 0, 0, 0, -0.02, 0, 0, -0.02, 0], 3)];
  geometry.morphTargetsRelative = true;
  const face = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  face.morphTargetDictionary = { a: 0 };
  face.morphTargetInfluences = [0];
  actor.add(face);
  actor.updateMatrixWorld(true);
  const rig = {
    head: { bone: head, baseQuat: head.quaternion.clone() },
    rightUpperArm: { bone: upper }, rightLowerArm: { bone: lower }, rightHand: hand,
    rightPalm: new THREE.Vector3(1, 0, 0), rightFingers: [{ finger: 'middle', segment: 0, bone: finger }]
  };
  const mouth = actor.worldToLocal(resolveFace(rig, actor, 1.5).mouth);
  assert.ok(Math.abs(mouth.y - 1.1) < 1e-6 && Math.abs(mouth.z - 0.16) < 1e-6, 'the mouth is found from the lip shape');

  const pose = createAppleEatingAction().aim(0.6, { rig, actor, height: 1.5 });
  reachHand(upper, lower, hand, pose.rightTarget, 1, pose.rightBend);
  twistToPalm(lower, hand, rig.rightPalm, pose.rightPalm, 1, actor);
  actor.updateMatrixWorld(true);
  const apple = hand.children.find(child => child.name === 'garden-held-apple');
  const center = actor.worldToLocal(apple.getWorldPosition(new THREE.Vector3()));
  const radius = apple.scale.x * 0.105;
  assert.ok(Math.abs(center.x) < 0.02 && Math.abs(center.y - 1.1) < 0.03, `apple is at the mouth: ${center.toArray()}`);
  assert.ok(center.z - radius > 0.14, `apple stays outside the face: ${center.z}`);
  assert.ok(actor.worldToLocal(hand.getWorldPosition(new THREE.Vector3())).z > center.z, 'the hand is behind the apple, not inside the face');
});

test('apple eating skips degenerate actor rotations instead of producing invalid targets', () => {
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
  actor.quaternion.set(0, 0, 0, 0);
  actor.updateMatrixWorld(true);
  const action = createAppleEatingAction();
  const pose = action.aim(0.9, {
    actor,
    rig: { head: { bone: head }, rightUpperArm: { bone: upper }, rightLowerArm: { bone: lower }, rightHand: hand },
    height: 1.6
  });
  assert.deepEqual(pose, {}, 'a degenerate avatar rotation must not reach hand IK');
  assert.ok([upper.quaternion.x, upper.quaternion.y, upper.quaternion.z, upper.quaternion.w].every(Number.isFinite));
});

test('the held apple remains in a raised grip pose after pickup', () => {
  const actor = new THREE.Group();
  const upper = new THREE.Bone();
  upper.position.set(0.2, 1.2, 0);
  const hand = new THREE.Bone();
  hand.position.set(0.3, 0.7, 0.1);
  actor.add(upper, hand);
  actor.updateMatrixWorld(true);
  const rig = { rightUpperArm: { bone: upper }, rightHand: hand };
  const hold = createAppleHoldingAction();
  const pose = hold.aim(0.5, { rig, actor, prone: 0 });
  assert.equal(hold.duration, 86400);
  assert.ok(pose.rightTarget.y > hand.getWorldPosition(new THREE.Vector3()).y);
  assert.equal(hand.children.find(child => child.name === 'garden-held-apple')?.visible, true);
  assert.equal(hand.children.find(child => child.name === 'garden-held-apple')?.scale.x < 0.68, true, 'held apple is compact enough to leave the grip visible');
  assert.ok(hand.children.find(child => child.name === 'garden-held-apple')?.position.length() < 0.06, 'apple center stays close to the palm');
});

test('pickup and return actions animate the hand between the basket and a holding pose', () => {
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
  const rig = { head: { bone: head }, rightUpperArm: { bone: upper }, rightLowerArm: { bone: lower }, rightHand: hand };
  const basketPosition = new THREE.Vector3(1, 0.4, 2);
  const pickup = createApplePickupAction(null, basketPosition);
  const pickPose = pickup.aim(0.3, { rig, actor, prone: 0 }).rightTarget.clone();
  const heldPose = pickup.aim(0.9, { rig, actor, prone: 0 }).rightTarget.clone();
  assert.ok(pickup.duration > 1.05, 'the arm stays up until the holding action takes over');
  assert.ok(pickPose.distanceTo(basketPosition) < heldPose.distanceTo(basketPosition));
  assert.ok(hand.children.some(child => child.name === 'garden-held-apple' && child.visible));

  const returning = createAppleReturnAction(null, basketPosition);
  const returnStart = returning.aim(0.05, { rig, actor, prone: 0 }).rightTarget.clone();
  const returnEnd = returning.aim(0.5, { rig, actor, prone: 0 }).rightTarget.clone();
  assert.ok(returnEnd.distanceTo(basketPosition) < returnStart.distanceTo(basketPosition));
});

test('MetAI walks to the basket, eats one apple and observes a cooldown', () => {
  const parent = new THREE.Group();
  const basket = createAppleBasket(parent);
  const position = basket.root.position.clone();
  const actor = { position };
  const companion = { actor: () => actor, isAuto: () => true };
  let room = 'garden';
  let time = 0;
  const game = createAppleBasketAiGame({
    ai: () => companion,
    basket: { get remaining() { return basket.remaining; }, feedCompanion: () => basket.setRemaining(basket.remaining - 1) },
    position: basket.root.position,
    room: () => room,
    world: () => ({ boxes: () => [], bounds: { minX: -30, maxX: 30, minZ: -60, maxZ: 10 } }),
    now: () => time
  });

  assert.equal(game.active(), true);
  const first = game.update({ position }, 'follow', 0.1, {});
  assert.equal(basket.remaining, 3, 'the apple stays in the basket until the bite');
  assert.equal(first.action.id, 'garden-eat-apple');
  game.update({ position }, 'wait', 0.4, {});
  assert.equal(basket.remaining, 3, 'the apple stays in the basket until the bite');
  game.update({ position }, 'wait', 0.3, {});
  assert.equal(basket.remaining, 2);
  const finished = game.update({ position }, 'wait', 1.5, {});
  assert.deepEqual(finished.action, {});
  assert.equal(game.active(), false);

  time += 1000;
  assert.equal(game.active(), false);
  time += 45000;
  assert.equal(game.active(), true);

  companion.isAuto = () => false;
  assert.equal(game.active(), false);
  room = 'lobby';
  assert.equal(game.active(), false);
  basket.dispose();
});

test('any object can be held and eaten without giving its size', () => {
  const actor = new THREE.Group();
  const bone = (parent, x, y, z = 0) => {
    const object = new THREE.Bone();
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  };
  const head = bone(actor, 0, 1.4);
  const upper = bone(actor, -0.16, 1.25);
  const lower = bone(upper, -0.02, -0.25);
  const hand = bone(lower, -0.02, -0.22);
  const finger = bone(hand, 0, -0.06);
  const rig = {
    head: { bone: head }, rightUpperArm: { bone: upper }, rightLowerArm: { bone: lower }, rightHand: hand,
    rightPalm: new THREE.Vector3(1, 0, 0), rightFingers: [{ finger: 'middle', segment: 0, bone: finger }]
  };
  actor.updateMatrixWorld(true);
  const root = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.2), new THREE.MeshBasicMaterial());
  const item = createHandItem({ create: () => ({ root }) });
  const pose = item.eat().aim(0.6, { rig, actor, height: 1.6 });
  assert.ok(Math.abs(root.scale.x * 0.3 - resolvePalm(rig).radius) < 1e-6, 'the object is scaled to the hand');
  reachHand(upper, lower, hand, pose.rightTarget, 1, pose.rightBend);
  twistToPalm(lower, hand, rig.rightPalm, pose.rightPalm, 1, actor);
  actor.updateMatrixWorld(true);
  const { mouth } = resolveFace(rig, actor, 1.6);
  assert.ok(root.getWorldPosition(new THREE.Vector3()).distanceTo(mouth) < 0.09, 'the object is brought to the mouth');
  assert.throws(() => createHandItem({ create: () => ({ root }), radius: 0 }), /radius/);
});
