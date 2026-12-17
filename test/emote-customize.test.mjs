import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { applyHeadPose, applyJointPose, readJoint, resetExtremities } from '../src/avatar/joint-pose.js';
import { cleanEmoteParams } from '../src/multiplayer/remote-action.js';
import {
  ALL_NAMES,
  anglesOf,
  fromQuaternion,
  levelFoot,
  isWithinLimits,
  limitFrame,
  limitsOf,
  mirrorFrame,
  placeFoot,
  rotationOf,
  solveLimb,
  toQuaternion
} from '../src/plugins/emote-customize/joints.js';
import { decodeMotion, encodeMotion, MAX_FRAMES, motionDefinition } from '../src/plugins/emote-customize/motion.js';
import { encodeState } from '../src/multiplayer/state-codec.js';

const near = (a, b, limit = 1e-3) => {
  for (const [i, v] of a.entries()) assert.ok(Math.abs(v - b[i]) < limit, `${a} ≠ ${b}`);
};
const DOWN = new THREE.Vector3(0, -1, 0);

// twist は、ボーンの軸の向きがモデルごとに異なることを表す
function makeRig(twist) {
  const root = new THREE.Group();
  const bone = (parent, y) => {
    const node = new THREE.Bone();
    node.quaternion.copy(twist);
    node.position.set(0, y, 0).applyQuaternion(parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    parent.add(node);
    root.updateMatrixWorld(true);
    return node;
  };
  const entry = (node) => ({ bone: node, baseQuat: node.quaternion.clone() });
  const spine = bone(root, 1);
  const upper = bone(spine, 0);
  const lower = bone(upper, -0.3);
  const hand = bone(lower, -0.3);
  return {
    root,
    hand,
    rig: { spine: entry(spine), rightUpperArm: entry(upper), rightLowerArm: entry(lower), rightHand: hand }
  };
}
const still = (pose) => ({ t: 0, blend: 1, def: { joints: () => pose } });

test('ボーンの軸が違うモデルでも、同じ姿勢になる', () => {
  const pose = {
    spine: toQuaternion([20, 0, 10]),
    rightUpperArm: toQuaternion([-90, 0, 0]),
    rightLowerArm: toQuaternion([0, 0, 40])
  };
  const twists = [new THREE.Quaternion(), new THREE.Quaternion(0.3, 0.5, -0.2, 0.8).normalize()];
  const ends = twists.map((twist) => {
    const { root, rig, hand } = makeRig(twist);
    applyJointPose(rig, root, still(pose), 1);
    root.updateMatrixWorld(true);
    for (const [name, rotation] of Object.entries(pose))
      assert.ok(readJoint(rig, root, name).angleTo(rotation) < 1e-3, name);
    return hand.getWorldPosition(new THREE.Vector3()).toArray();
  });
  near(ends[0], ends[1]);
  assert.ok(ends[0][2] > 0.2); // 腕は前に出る
});

test('手首は、エモートが終わると基準の向きに戻る', () => {
  const { root, rig, hand } = makeRig(new THREE.Quaternion());
  applyJointPose(rig, root, still({ rightHand: toQuaternion([0, 0, 50]) }), 1);
  assert.ok(hand.quaternion.angleTo(new THREE.Quaternion()) > 0.5);
  resetExtremities(rig);
  assert.ok(hand.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
  applyHeadPose(rig, root, { t: 0, blend: 1, def: {} }); // joints のない動作では何もしない
});

// 股関節の高さが 1 の脚。足首の高さは 0.1
function makeLegs() {
  const root = new THREE.Group();
  const rig = {};
  for (const [side, x] of [
    ['left', 0.1],
    ['right', -0.1]
  ]) {
    let parent = root;
    for (const [name, ...position] of [
      ['UpperLeg', x, 1, 0],
      ['LowerLeg', 0, -0.45, 0],
      ['Foot', 0, -0.45, 0]
    ]) {
      const bone = new THREE.Bone();
      bone.position.set(...position);
      parent.add(bone);
      parent = bone;
      if (name !== 'Foot') rig[side + name] = { bone, baseQuat: bone.quaternion.clone() };
    }
  }
  root.updateMatrixWorld(true);
  return { root, rig };
}

test('体のいちばん低い部分が床に着く高さに置き、offset の分だけずらす', () => {
  const { root, rig } = makeLegs();
  const apply = (pose, offset) => {
    root.position.set(0, 0, 0);
    for (const name of ['leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg'])
      rig[name].bone.quaternion.identity();
    const emote = still(pose);
    emote.def.offset = () => offset;
    applyJointPose(rig, root, emote, 1);
    return root.position.toArray();
  };
  const raised = toQuaternion([-60, 0, 0]);
  near(apply({ leftUpperLeg: raised }), [0, 0, 0]); // 片足で立つ
  near(apply({ leftUpperLeg: raised, rightUpperLeg: raised }), [0, -0.45, 0]);
  const forward = toQuaternion([-90, 0, 0]);
  near(apply({ leftUpperLeg: forward, rightUpperLeg: forward }), [0, -0.87, 0]); // お尻が床に着く
  near(apply({}, [0.2, -0.1, 0.3]), [0.2, -0.1, 0.3]);
});

test('腰を下げると、足は床に残るか前へ滑り、足の裏は床と平行になる', () => {
  const foot = new THREE.Vector3(0, 0.1, 0);
  const at = (y, z = 0) => placeFoot(new THREE.Vector3(0, y, z), foot, 0.9);
  near(at(0.7).toArray(), [0, 0.1, 0]);
  const sitting = at(0.13);
  assert.equal(sitting.y, 0.1);
  assert.ok(sitting.z > 0.35);
  assert.ok(at(0.9, -2).z < -1); // 届かない足は引き寄せる
  const [upper, lower] = [toQuaternion([-60, 0, 0]), toQuaternion([90, 0, 0])];
  const level = levelFoot('leftFoot', upper, lower);
  assert.ok(upper.clone().multiply(lower).multiply(level).angleTo(new THREE.Quaternion()) < 1e-3);
});

test('動きは文字列に変換して元に戻せ、すべての関節を使っても送れる長さに収まる', () => {
  const full = Object.fromEntries(ALL_NAMES.map((name, i) => [name, [i * 7, -170, 33.3]]));
  const frames = Array.from({ length: MAX_FRAMES }, () => full);
  const text = encodeMotion({ step: 0.7, repeat: 4, frames });
  const decoded = decodeMotion(text);
  assert.equal(decoded.step, 0.7);
  assert.equal(decoded.repeat, 4);
  for (const name of ALL_NAMES) near(decoded.frames[0][name], full[name], 0.11);
  assert.equal(cleanEmoteParams({ motion: text }).motion, text);
  const action = { id: 'custom-emote', params: { motion: text } };
  assert.ok(encodeState({ seq: 1, id: 'a', p: [0, 0, 0, 0], pose: null, action }));
  assert.deepEqual(decodeMotion(encodeMotion({ step: 1, repeat: 1, frames: [{}] })).frames, [{}]);
});

test('届いた動きの形式が正しくなければ受け付けない', () => {
  for (const bad of [null, '', 'AA', 'AA.xyz', 'AA._AAAAAA', `AA${'.'.repeat(MAX_FRAMES + 1)}`, '<script>'])
    assert.equal(decodeMotion(bad), null);
  assert.equal(cleanEmoteParams({ motion: 'A'.repeat(2000) }).motion, undefined);
  assert.equal(cleanEmoteParams({ motion: '<b>' }).motion, undefined);
});

test('回転の表し方の変換と左右反転', () => {
  near(fromQuaternion(toQuaternion([30, -120, 45])), [30, -120, 45], 0.11);
  const frame = { leftHand: [10, 20, 30], head: [5, 6, 0], leftIndex: [50, 60, 10], hips: [10, 5, 20] };
  assert.deepEqual(mirrorFrame(frame), {
    rightHand: [10, -20, -30],
    head: [5, -6, 0],
    rightIndex: [50, 60, 10],
    hips: [-10, 5, 20]
  });
  assert.deepEqual(mirrorFrame(mirrorFrame(frame)), frame);
});

test('スライダーの値は、前と体の外側を正とする', () => {
  const direction = (name, angles) => DOWN.clone().applyQuaternion(rotationOf(name, angles)).toArray();
  near(direction('rightUpperArm', [90, 0, 0]), [0, 0, 1]);
  near(direction('rightUpperArm', [0, 90, 0]), [-1, 0, 0]);
  near(direction('leftUpperArm', [0, 90, 0]), [1, 0, 0]);
  near(direction('leftLowerLeg', [90, 0, 0]), [0, 0, -1]);
  for (const name of ['head', 'leftUpperArm', 'rightLowerLeg'])
    near(anglesOf(name, rotationOf(name, [30, -20, 50])), [30, -20, 50], 0.11);
});

test('コマを順に切り替え、最後のコマは終わりまで保つ', () => {
  const def = motionDefinition({ step: 1, repeat: 2, frames: [{}, { head: [0, 60, 0], leftIndex: [80, 40, 0] }] });
  assert.equal(def.duration, 4);
  near([0, 0.5, 1, 2, 3, 3.9].map((t) => fromQuaternion(def.joints(t).head)[1]), [0, 30, 60, 0, 60, 60]);
  near(def.fingers(0.5).leftIndex, [40, 20, 0]);
});

test('ひじとひざは一方向にだけ曲げ、足りない向きは上の関節をひねって補う', () => {
  const v = (...a) => new THREE.Vector3(...a).normalize();
  const rest = { upper: DOWN, lower: DOWN };
  const cases = [
    ['rightUpperArm', v(-1, 0, 0), v(0, 1, 0.2)], // 横に上げた腕の先を上へ
    ['leftUpperArm', v(0, 0, 1), v(-1, 0, 0)], // 前に出した腕の先を内側へ
    ['leftUpperLeg', v(0, 0, 1), v(0, -1, 0)] // 椅子に座る
  ];
  for (const [name, upper, lower] of cases) {
    const result = solveLimb(name, { rest, upper, lower });
    const lowerName = name.replace('Upper', 'Lower');
    const reached = DOWN.clone().applyQuaternion(result[lowerName]).applyQuaternion(result[name]);
    assert.ok(reached.angleTo(lower) < 0.02, name);
    const [bend, side, twist] = anglesOf(lowerName, result[lowerName]);
    assert.ok(bend > 60 && Math.abs(side) < 1 && Math.abs(twist) < 1, `${name} ${[bend, side, twist]}`);
  }
});

test('可動域を超えた値を収める。収めた値は、もう一度収めても変わらない', () => {
  const frame = {
    leftLowerLeg: fromQuaternion(rotationOf('leftLowerLeg', [-60, 40, 90])),
    rightHand: fromQuaternion(rotationOf('rightHand', [20, 0, 170])),
    leftIndex: [200, -90, 50]
  };
  assert.equal(isWithinLimits(frame), false);
  const limited = limitFrame(frame);
  near(anglesOf('leftLowerLeg', toQuaternion(limited.leftLowerLeg)), [0, 5, 15], 0.5);
  near(anglesOf('rightHand', toQuaternion(limited.rightHand)), [20, 0, limitsOf('rightHand')[2][1]], 0.5);
  assert.deepEqual(limited.leftIndex, [90, -15, 20]);
  assert.equal(isWithinLimits(limited), true);
});
