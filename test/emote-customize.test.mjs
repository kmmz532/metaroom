import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { applyHeadPose, applyJointPose, JOINT_NAMES, readJoint, resetHands } from '../src/avatar/joint-pose.js';
import { cleanEmoteParams } from '../src/multiplayer/remote-action.js';
import {
  anglesOf,
  decodeMotion,
  encodeMotion,
  fromQuaternion,
  MAX_FRAMES,
  mirrorFrame,
  motionDefinition,
  rotationOf,
  toQuaternion
} from '../src/plugins/emote-customize/motion.js';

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
    applyJointPose(rig, root, still(pose));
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
  applyJointPose(rig, root, still({ rightHand: toQuaternion([0, 0, 50]) }));
  assert.ok(hand.quaternion.angleTo(new THREE.Quaternion()) > 0.5);
  resetHands(rig);
  assert.ok(hand.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
  applyHeadPose(rig, root, { t: 0, blend: 1, def: {} }); // joints のない動作では何もしない
});

test('脚を曲げると、低い方の足が床に着く量だけ体を下げる', () => {
  const { root, rig } = makeRig(new THREE.Quaternion());
  const raised = toQuaternion([-60, 0, 0]);
  assert.ok(Math.abs(applyJointPose(rig, root, still({ leftUpperLeg: raised }))) < 1e-6);
  const both = applyJointPose(rig, root, still({ leftUpperLeg: raised, rightUpperLeg: raised }));
  assert.ok(Math.abs(both - 0.5) < 1e-6);
});

test('動きは文字列に変換して元に戻せ、すべての関節を使っても送れる長さに収まる', () => {
  const full = Object.fromEntries(JOINT_NAMES.map((name, i) => [name, [i * 10, -170, 33.3]]));
  const frames = Array.from({ length: MAX_FRAMES }, () => ({ ...full, grip: 0.5 }));
  const text = encodeMotion({ step: 0.7, repeat: 4, frames });
  const decoded = decodeMotion(text);
  assert.equal(decoded.step, 0.7);
  assert.equal(decoded.repeat, 4);
  assert.equal(decoded.frames[5].grip, 0.5);
  for (const name of JOINT_NAMES) near(decoded.frames[0][name], full[name], 0.11);
  assert.equal(cleanEmoteParams({ motion: text }).motion, text);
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
  const frame = { leftHand: [10, 20, 30], head: [5, 6, 0], grip: 1 };
  assert.deepEqual(mirrorFrame(frame), { rightHand: [10, -20, -30], head: [5, -6, 0], grip: 1 });
  assert.deepEqual(mirrorFrame(mirrorFrame(frame)), frame);
});

test('スライダーの値は、前と体の外側を正とする', () => {
  const direction = (name, angles) => DOWN.clone().applyQuaternion(rotationOf(name, angles)).toArray();
  near(direction('rightUpperArm', [90, 0, 0]), [0, 0, 1]);
  near(direction('rightUpperArm', [0, 90, 0]), [-1, 0, 0]);
  near(direction('leftUpperArm', [0, 90, 0]), [1, 0, 0]);
  near(direction('leftLowerLeg', [90, 0, 0]), [0, 0, -1]);
  for (const name of ['head', 'leftUpperArm', 'rightLowerLeg'])
    assert.deepEqual(anglesOf(name, rotationOf(name, [30, -20, 50])), [30, -20, 50]);
});

test('コマを順に切り替え、最後のコマは終わりまで保つ', () => {
  const def = motionDefinition({ step: 1, repeat: 2, frames: [{}, { head: [0, 60, 0], grip: 1 }] });
  assert.equal(def.duration, 4);
  near([0, 0.5, 1, 2, 3, 3.9].map((t) => fromQuaternion(def.joints(t).head)[1]), [0, 30, 60, 0, 60, 60]);
  assert.equal(def.grip(3.5), 1);
});
