import assert from 'node:assert/strict';
import test from 'node:test';
import { dampSpeed } from '../src/util.js';
import * as THREE from 'three';
import { AvatarController } from '../src/avatar/avatar-controller.js';
import { FLOOR_SIT_HEIGHT, rigHipY, createTrackedHands, followBlend, createGait, applyBodyPose, reachHand, rotateBoneWorld } from '../src/avatar/pose.js';

// 棒と箱だけの人形。同じものを自分用と相手用に作り、同じ入力で同じ姿勢になるかを確かめる
function figure() {
  const actor = new THREE.Group();
  const root = new THREE.Group();
  actor.add(root);
  const rig = { hipY: 0, leftFingers: [], rightFingers: [] };
  const add = (name, parent, x, y) => {
    const bone = new THREE.Bone();
    bone.position.set(x, y, 0);
    parent.add(bone);
    bone.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1)));
    rig[name] = { bone, axis: new THREE.Vector3(1, 0, 0), baseQuat: new THREE.Quaternion() };
    return bone;
  };
  const hips = add('hips', root, 0, 0.8);
  const spine = add('spine', hips, 0, 0.15);
  const chest = add('chest', spine, 0, 0.2);
  add('head', add('neck', chest, 0, 0.2), 0, 0.1);
  for (const [side, x] of [['left', 0.15], ['right', -0.15]]) {
    const lower = add(`${side}LowerArm`, add(`${side}UpperArm`, chest, x, 0.15), 0, -0.25);
    const hand = new THREE.Bone();
    hand.position.y = -0.25;
    lower.add(hand);
    rig[`${side}Hand`] = hand;
    add(`${side}LowerLeg`, add(`${side}UpperLeg`, hips, x / 2, 0), 0, -0.4);
  }
  return { actor, root, rig, height: 1.7 };
}
const emoteDef = { duration: 2, blendTime: 0.4, body: () => ({ lean: 20, crouch: 0.3 }) };

for (const [name, p, action] of [
  ['walking', [0, 0, 0, 0, 1, 0.5, 0, 1.2], {}],
  ['crouching', [0, 1, 0.5, 0, 0, 0, 0, 0], {}],
  ['lying down', [0, 0, 0, 1, 0, 0, 0, 0], {}],
  ['sitting on the floor', [1, 0, 0, 0, 0, 0, 0, 0], { floor: true }],
  ['jumping', [0, 0, 0, 0, 0, 0, 0, 0], { tuck: 0.7 }],
  ['an emote', [0, 0, 0, 0, 0, 0, 0, 0], { id: 'bow', t: 0.3 }]
])
  test(`${name} looks the same to the player and to others`, () => {
    const mine = figure();
    const theirs = figure();
    const [, crouch, deep, prone] = p;
    const t = action.t ?? 0;
    const local = new AvatarController({
      local: {
        look: { yaw: 0, pitch: 0 },
        lookTarget: () => ({ yaw: 0.3, pitch: 0.1 }),
        context: () => ({
          ...mine,
          hipY: mine.height * 0.5,
          local: true,
          hands: createTrackedHands(),
          crouch,
          deep,
          prone,
          tuck: action.tuck ?? 0,
          floor: action.floor,
          emote: action.id ? { id: 'bow', def: emoteDef, t, blend: t / 0.4 } : { id: null }
        })
      }
    });
    const remote = new AvatarController({ ...theirs, resolveEmote: (id) => (id === 'bow' ? emoteDef : null) });
    for (let i = 0; i < 30; i++) {
      local.update(1 / 60, { pose: p });
      remote.update(1 / 60, { pose: p, action: { ...action, look: [0.3, 0.1] } });
    }
    for (const f of [mine, theirs]) f.actor.updateMatrixWorld(true);
    for (const key of Object.keys(mine.rig)) {
      if (!mine.rig[key]?.bone) continue;
      const a = mine.rig[key].bone.matrixWorld.elements;
      theirs.rig[key].bone.matrixWorld.elements.forEach((v, i) => assert.ok(Math.abs(v - a[i]) < 1e-6, `${key} differs`));
    }
    assert.equal(remote.floorLift, local.floorLift);
    if (prone) assert.ok(new THREE.Box3().setFromObject(theirs.root).min.y > -1e-3);
  });

test('a received posture settles exactly, so lying down ends for others too', () => {
  let prone = 1;
  for (let i = 0; i < 60; i++) prone = followBlend(prone, 0, 1 / 60);
  assert.equal(prone, 0);
});

test('plugin pose fields reach others through the remote pose context', () => {
  const mine = figure();
  const theirs = figure();
  const local = new AvatarController({
    local: {
      look: { yaw: 0, pitch: 0 },
      lookTarget: () => ({ yaw: 0, pitch: 0 }),
      context: () => ({ ...mine, hipY: mine.height * 0.5, local: true, hands: createTrackedHands(), heldRight: 1, emote: { id: null } })
    }
  });
  const remote = new AvatarController({
    ...theirs,
    remoteContext: (context, action) => ({ ...context, heldRight: action.held })
  });
  const pose = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 30; i++) {
    local.update(1 / 60, { pose });
    remote.update(1 / 60, { pose, action: { held: 1 } });
  }
  for (const f of [mine, theirs]) f.actor.updateMatrixWorld(true);
  const a = mine.rig.rightUpperArm.bone.matrixWorld.elements;
  theirs.rig.rightUpperArm.bone.matrixWorld.elements.forEach((v, i) => assert.ok(Math.abs(v - a[i]) < 1e-6));
  const idle = figure();
  const plain = new AvatarController(idle);
  for (let i = 0; i < 30; i++) plain.update(1 / 60, { pose, action: { held: 1 } });
  idle.actor.updateMatrixWorld(true);
  assert.notDeepEqual(idle.rig.rightUpperArm.bone.matrixWorld.elements, a);
});

test('spring synchronization detects translation, rotation and model changes', () => {
  const f = figure();
  const controller = new AvatarController(f);
  const model = {};
  assert.equal(controller.prepareSpringFrame(f.actor, model), true);
  f.actor.position.x = 0.02;
  f.actor.rotation.y = 0.1;
  assert.equal(controller.prepareSpringFrame(f.actor, model), false);
  f.actor.rotation.y += Math.PI;
  assert.equal(controller.prepareSpringFrame(f.actor, model), true);
  f.actor.position.x += 2;
  assert.equal(controller.prepareSpringFrame(f.actor, model), true);
  assert.equal(controller.prepareSpringFrame(f.actor, {}), true);
});

test('positional face metadata is not invoked as a facial animation callback', () => {
  const f = figure();
  let facePoseCalls = 0;
  const controller = new AvatarController({
    ...f,
    resolveEmote: id => id === 'look-at-point'
      ? { duration: 2, face: { x: 3, z: 4 }, facePose: () => { facePoseCalls++; } }
      : null
  });
  const pose = [0, 0, 0, 0, 0, 0, 0, 0];
  assert.doesNotThrow(() => controller.update(1 / 60, {
    pose,
    action: { id: 'look-at-point', t: 0.2 }
  }));
  assert.equal(facePoseCalls, 1, 'only the dedicated facePose callback is executed');
});

test('an emote with positional face metadata and no facial callback remains valid', () => {
  const f = figure();
  const controller = new AvatarController({
    ...f,
    resolveEmote: id => id === 'look-at-point'
      ? { duration: 2, face: { x: -2, z: 5 } }
      : null
  });
  const pose = [0, 0, 0, 0, 0, 0, 0, 0];
  assert.doesNotThrow(() => controller.update(1 / 60, {
    pose,
    action: { id: 'look-at-point', t: 0.2 }
  }));
});

test('hand IK ignores non-finite targets and degenerate arm transforms', () => {
  const f = figure();
  const upper = f.rig.rightUpperArm.bone;
  const lower = f.rig.rightLowerArm.bone;
  const hand = f.rig.rightHand;
  const before = [upper.quaternion.clone(), lower.quaternion.clone()];
  const invalidTarget = new THREE.Vector3(Number.NaN, 0, 0);
  assert.equal(reachHand(upper, lower, hand, invalidTarget, 1, new THREE.Vector3(0, -1, 0)), false);
  assert.ok(upper.quaternion.equals(before[0]));
  assert.ok(lower.quaternion.equals(before[1]));

  const validTarget = new THREE.Vector3(0.4, 0.8, 0.3);
  upper.position.x = Number.NaN;
  assert.equal(reachHand(upper, lower, hand, validTarget, 1, new THREE.Vector3(0, -1, 0)), false);
  assert.ok(Number.isFinite(lower.quaternion.x));
});

test('bone IK rejects singular parent matrices without writing invalid quaternions', () => {
  const f = figure();
  const upper = f.rig.rightUpperArm.bone;
  const before = upper.quaternion.clone();
  upper.parent.scale.set(0, 1, 1);
  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5);
  assert.equal(rotateBoneWorld(upper, rotation), false);
  assert.ok(upper.quaternion.equals(before));
  assert.ok([upper.quaternion.x, upper.quaternion.y, upper.quaternion.z, upper.quaternion.w].every(Number.isFinite));
});

test('spring runtime skips an avatar tree containing non-finite transforms', () => {
  const f = figure();
  const controller = new AvatarController(f);
  const mesh = f.root.children[0].children[0];
  mesh.position.x = Number.NaN;
  let updates = 0;
  let resets = 0;
  const manager = { reset: () => resets++ };
  assert.equal(controller.prepareSpringFrame(f.actor, {}), null);
  assert.equal(controller.updateSpringRuntime(1 / 60, f.actor, manager, () => updates++), false);
  assert.equal(updates, 0, 'invalid transforms must not reach the spring runtime');
  assert.equal(resets, 0, 'invalid transforms must not trigger a spring reset');

  const clean = figure();
  const recovery = new AvatarController(clean);
  const bone = clean.rig.head.bone;
  assert.equal(recovery.updateSpringRuntime(1 / 60, clean.actor, manager, () => { bone.position.x = Number.NaN; }), false);
  assert.ok(Number.isFinite(bone.position.x), 'invalid transforms produced by a runtime update are recovered before rendering');
});

test('native VRM update limits long frame steps and resets only on discontinuity', () => {
  const f = figure();
  const controller = new AvatarController(f);
  let resets = 0;
  const steps = [];
  const vrm = { springBoneManager: { reset: () => resets++ }, update: dt => steps.push(dt) };
  controller.updateNativeVrm(1, f.actor, vrm);
  controller.updateNativeVrm(1 / 60, f.actor, vrm);
  assert.equal(resets, 1);
  assert.deepEqual(steps, [0.05, 1 / 60]);
});

test('native and reconstructed spring runtimes use identical frame steps and resets', () => {
  const a = figure(), b = figure();
  const native = new AvatarController(a), shared = new AvatarController(b);
  const logA = [], logB = [];
  const vrm = { springBoneManager: { reset: () => logA.push('reset') }, update: dt => logA.push(dt) };
  const manager = { reset: () => logB.push('reset'), update: dt => logB.push(dt) };
  for (const [x, yaw, dt] of [[0, 0, 0.016], [0.02, 0.1, 0.016], [0.04, 0.2, 0.016], [2, 0.2, 0.2], [2, 3, 0.016]]) {
    for (const f of [a, b]) { f.actor.position.x = x; f.actor.rotation.y = yaw; }
    native.updateNativeVrm(dt, a.actor, vrm);
    shared.updateSpringRuntime(dt, b.actor, manager, step => manager.update(step));
  }
  assert.deepEqual(logA, logB);
  assert.equal(logA.filter(x => x === 'reset').length, 3);
});

test('gait pose snapshot preserves the multiplayer pose layout', () => {
  const gait = createGait();
  Object.assign(gait.state, { walk: 0.5, run: 0.2, sprint: 0.1, cycle: 2 });
  assert.deepEqual(gait.pose(1, 0.3, 0.2, 0), [1, 0.3, 0.2, 0, 0.5, 0.2, 0.1, 2]);
});

test('speed response is independent of frame subdivision', () => {
  for (const [from, to] of [[0, 2], [2, 0]]) {
    const single = dampSpeed(from, to, 0.2, 5, 8);
    let split = from;
    for (let i = 0; i < 12; i++) split = dampSpeed(split, to, 0.2 / 12, 5, 8);
    assert.ok(Math.abs(single - split) < 1e-10);
    assert.equal(dampSpeed(from, to, 0, 5, 8), from);
  }
});

test('a fully raised pen wrist remains stable through the walking cycle and wrist roll', () => {
  const f = figure();
  const heldAim = [0.1, -0.75, 0.8];
  const controller = new AvatarController({
    local: {
      look: { yaw: 0, pitch: 0 },
      lookTarget: () => ({ yaw: 0, pitch: 0 }),
      context: () => ({ ...f, hipY: f.height * 0.5, local: true, heldRight: 1, penGrip: 1, heldAim, emote: { id: null } })
    }
  });
  controller.update(1 / 60, { pose: [0, 0, 0, 0, 1, 0, 0, 0] });
  const initial = f.rig.rightHand.getWorldPosition(new THREE.Vector3());
  for (let i = 1; i <= 20; i++) {
    controller.update(1 / 60, { pose: [0, 0, 0, 0, 1, 0, 0, i * Math.PI / 10] });
    assert.ok(f.rig.rightHand.getWorldPosition(new THREE.Vector3()).distanceTo(initial) < 0.025);
  }
});

test('scripted recline pivots around the hips without moving the collision actor', () => {
  const f = figure();
  const context = { ...f, hipY: .8, restHeight: .24 };
  f.actor.position.set(2, 0, 3);
  const render = recline => applyBodyPose(0, 0, 0, 0, 0, .016, { ...context, recline });
  render(0);
  assert.equal(f.root.rotation.x, 0);
  render(.5);
  assert.ok(f.root.rotation.x < -.4 && f.root.rotation.x > -1.4);
  render(1);
  assert.ok(f.root.rotation.x < -1.5);
  assert.ok(Math.abs(f.rig.hips.bone.getWorldPosition(new THREE.Vector3()).y - .24) < .001);
  assert.deepEqual(f.actor.position.toArray(), [2, 0, 3]);
  render(0);
  assert.equal(f.root.rotation.x, 0);
  assert.ok(Math.abs(f.root.position.y) < .001);
});

test('remote presentation reports active emotes only until their duration ends', () => {
  const root = new THREE.Group();
  const controller = new AvatarController({
    root,
    actor: root,
    resolveEmote: id => id === 'wave' ? { duration: 1 } : null
  });
  const pose = [0, 0, 0, 0, 0, 0, 0, 0];
  assert.equal(controller.update(1 / 60, { pose, action: { id: 'wave', t: 0 }, actionAge: 0.5 }), true);
  assert.equal(controller.update(1 / 60, { pose, action: { id: 'wave', t: 0 }, actionAge: 1.1 }), false);
});

test('remote presentation detects morph changes and releases after they settle', () => {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh();
  mesh.morphTargetInfluences = [0];
  root.add(mesh);
  const controller = new AvatarController({ root, actor: root });
  assert.equal(controller.update(1 / 60), false);
  mesh.morphTargetInfluences[0] = 0.4;
  assert.equal(controller.update(1 / 60), true);
  assert.equal(controller.update(1 / 60), false);
});

test('remote presentation remains active for MToon UV animation only when a speed is configured', () => {
  const root = new THREE.Group();
  const animated = new AvatarController({
    root,
    actor: root,
    animatedMaterials: [{ uvAnimationScrollXSpeedFactor: 0.1 }]
  });
  const still = new AvatarController({
    root: new THREE.Group(),
    animatedMaterials: [{ uvAnimationScrollXSpeedFactor: 0 }]
  });
  assert.equal(animated.update(1 / 60), true);
  assert.equal(still.update(1 / 60), false);
});

test('remote avatar exposes its next auto-blink deadline through the shared sampler', () => {
  const root = new THREE.Group();
  const controller = new AvatarController({ root, actor: root });
  controller.expressionTargets = new Map([['blink', 'blink']]);
  controller.lastAction = { blink: true, blinkClock: [1234, 0] };
  controller.lastActionAge = 0;
  const delay = controller.nextAutoBlinkIn();
  assert.ok(delay > 0 && delay < 8500, String(delay));
  assert.equal(controller.nextAutoBlinkIn(), delay, 'the cached deadline does not drift');
  controller.lastAction.blink = false;
  assert.equal(controller.nextAutoBlinkIn(), null);
  assert.equal(controller.isAutoBlinking(), false);
});

test('local avatar motion tracking attaches when the avatar model is loaded later', () => {
  const actor = new THREE.Group();
  const root = new THREE.Group();
  const bone = new THREE.Bone();
  actor.add(root);
  root.add(bone);
  const local = {
    context: () => ({ root, actor, rig: null, anxiousGaze: 0 }),
    lookTarget: () => ({ yaw: 0, pitch: 0 }),
    look: { yaw: 0, pitch: 0 },
    vrm: () => null
  };
  const controller = new AvatarController({ local });
  assert.equal(controller.update(1 / 60), false);
  bone.rotation.x = 0.2;
  assert.equal(controller.update(1 / 60), true);
  assert.equal(controller.update(1 / 60), false);
});

test('local presentation activity includes MToon UV animation on the loaded model', () => {
  const actor = new THREE.Group();
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.material.uvAnimationScrollXSpeedFactor = 0.1;
  root.add(mesh);
  actor.add(root);
  const controller = new AvatarController({
    local: {
      context: () => ({ root, actor, rig: null, anxiousGaze: 0 }),
      lookTarget: () => ({ yaw: 0, pitch: 0 }),
      look: { yaw: 0, pitch: 0 },
      vrm: () => null
    }
  });
  assert.equal(controller.update(1 / 60), true);
  mesh.material.uvAnimationScrollXSpeedFactor = 0;
  assert.equal(controller.update(1 / 60), false);
});

const worldY = (bone) => bone.getWorldPosition(new THREE.Vector3()).y;
function posed(p, action, floorY = 0) {
  const f = figure();
  f.actor.position.y = floorY;
  const remote = new AvatarController(f);
  for (let i = 0; i < 10; i++) remote.update(1 / 60, { pose: p, action });
  f.actor.updateMatrixWorld(true);
  return f.rig;
}
for (const floorY of [0, 3])
  test(`lying down rests the hips, knees and elbows on a floor at ${floorY} m`, () => {
    const rig = posed([0, 0, 0, 1, 0, 0, 0, 0], {}, floorY);
    for (const name of ['leftUpperLeg', 'leftLowerLeg', 'leftLowerArm', 'rightLowerArm']) {
      const y = worldY(rig[name].bone) - floorY;
      assert.ok(y > 0 && y < 0.2, `${name} is ${y.toFixed(3)} m above the floor`);
    }
  });

test('sitting on the floor puts the hips and the feet on it', () => {
  const hipY = 0.8;
  const rig = posed([1, 0, 0, 0, 0, 0, 0, 0], { floor: true }, -(1 - FLOOR_SIT_HEIGHT) * rigHipY({}, 1.7));
  assert.ok(Math.abs(worldY(rig.leftUpperLeg.bone)) < 0.2 * hipY);
  assert.ok(worldY(rig.leftLowerLeg.bone) > worldY(rig.leftUpperLeg.bone), 'the knees are up');
});

for (const [name, action, rest] of [['a chair', { sitHeight: 0.5 }, 'on the thighs'], ['the floor', { floor: true }, 'around the shins']])
  test(`sitting on ${name} rests both hands ${rest}, and standing up releases them`, () => {
    const f = figure();
    const controller = new AvatarController(f);
    const hands = [f.rig.leftHand, f.rig.rightHand];
    const step = (pose, action) => {
      for (let i = 0; i < 10; i++) controller.update(1 / 60, { pose, action });
      f.actor.updateMatrixWorld(true);
    };
    const at = (object) => object.getWorldPosition(new THREE.Vector3());
    step([0, 0, 0, 0, 0, 0, 0, 0], {});
    const standing = hands.map((hand) => hand.quaternion.clone());
    step([1, 0, 0, 0, 0, 0, 0, 0], action);
    for (const side of ['left', 'right']) {
      const [hip, knee, hand] = [f.rig[`${side}UpperLeg`].bone, f.rig[`${side}LowerLeg`].bone, f.rig[`${side}Hand`]].map(at);
      if (action.floor) {
        assert.ok(hand.z > knee.z - 0.1 && hand.y < knee.y, `${side} hand is in front of the shin`);
        assert.ok(Math.abs(hand.x - f.actor.position.x) < 0.12, `${side} hand is near the middle, at ${hand.x.toFixed(3)} m`);
        continue;
      }
      const thigh = new THREE.Line3(hip, knee);
      const near = thigh.closestPointToPoint(hand, true, new THREE.Vector3());
      const gap = hand.distanceTo(near) / hip.distanceTo(knee);
      assert.ok(gap > 0.2 && gap < 0.6, `${side} hand is ${gap.toFixed(2)} thigh lengths away`);
      assert.ok(hand.y > near.y, `${side} hand is above the thigh`);
    }
    step([0, 0, 0, 0, 0, 0, 0, 0], {});
    hands.forEach((hand, i) => assert.ok(hand.quaternion.angleTo(standing[i]) < 1e-6));
  });
