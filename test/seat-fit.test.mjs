import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { applyBodyPose, chairLegs } from '../src/avatar/pose.js';
import { measureSeatEdge } from '../src/player/seat-edge.js';
import { createSitting } from '../src/player/sitting.js';
import { createSpatialQuery } from '../src/player/spatial.js';

const DEG = Math.PI / 180;
// 脚の角度から、床を0としたときの足の裏の高さを求める（股関節の高さに対する割合）
const soleHeight = (height, { thigh, ankle }) => {
  const { hip, knee } = chairLegs(height, { thigh, ankle });
  return height - thigh * Math.cos(hip) - (1 - thigh - ankle) * Math.cos(hip - knee) - ankle;
};

for (const [name, leg] of [['標準の体形', { thigh: 0.48, ankle: 0.1 }], ['すねの長い体形', { thigh: 0.36, ankle: 0.26 }]])
  test(`座面の高さが違っても足が床に埋まらず、届く範囲では床に着く（${name}）`, () => {
    for (let height = 0.3; height <= 1.2; height += 0.02)
      assert.ok(soleHeight(height, leg) > -0.005, `高さ ${height.toFixed(2)} で足が床に埋まる`);
    for (let height = 0.52; height <= 0.8; height += 0.02)
      assert.ok(Math.abs(soleHeight(height, leg)) < 0.02, `高さ ${height.toFixed(2)} で足が床から離れる`);
  });

test('低い座面ではすねを前へ出し、高い座面では太ももを下げる', () => {
  const low = chairLegs(0.5);
  assert.ok(low.hip > low.knee && low.foot > 0);
  const high = chairLegs(0.75);
  assert.ok(high.hip < 80 * DEG && high.foot === 0);
});

function room() {
  const scene = new THREE.Scene();
  const actor = new THREE.Group();
  const seatMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 0.8));
  seatMesh.position.set(0, 0.4, 0);
  scene.add(actor, seatMesh);
  scene.updateMatrixWorld(true);
  return { scene, actor, seatMesh, seat: { x: 0, wz: 0, seatY: 0.45, faceYaw: 0 } };
}

test('座面の前端を実際の形から測り、奥行きがあれば膝が前端を越える位置まで前へ寄せる', () => {
  const { actor, seatMesh, seat } = room();
  assert.ok(Math.abs(measureSeatEdge(seat, actor) - 0.4) < 0.03);
  const sitting = createSitting({
    actor, seats: () => [seat], hipY: () => 0.8,
    movement: { jumping: () => false, isProne: () => false, resolveCollisions: () => {}, advanceGait: () => {} }
  });
  actor.position.set(0, 0, 0.6);
  sitting.sitDown(seat);
  for (let t = 0; t < 4; t += 1 / 60) sitting.update(1 / 60, false);
  assert.equal(sitting.state.phase, 'seated');
  assert.ok(actor.position.z + 0.48 * 0.8 > 0.4 + 0.08, '膝が座面の前端より前に出る');
  assert.ok(Math.abs(sitting.state.hipHeight * 0.8 - (0.45 + 0.8 * 0.09)) < 0.002);
  seatMesh.visible = false;
  assert.equal(measureSeatEdge(seat, actor), undefined, '見えない物は座面とみなさない');
});

test('座面の高さが0.45 mと異なる椅子にも座れ、別の段の椅子には座れない', () => {
  const actor = { position: new THREE.Vector3(0.5, 0, 0) };
  const floor = { minX: -5, maxX: 5, minZ: -5, maxZ: 5, topY: 0 };
  const deck = { minX: -5, maxX: 0, minZ: -5, maxZ: 5, topY: 0.6 };
  const reach = (supports, seatY) => createSpatialQuery({ actor, supports: () => supports }).canReachSeat({ x: -0.2, wz: 0, seatY });
  for (const seatY of [0.3, 0.45, 0.625, 0.75]) assert.equal(reach([floor], seatY), true, `${seatY} m`);
  assert.equal(reach([floor, deck], 1.05), false);
});

// 股関節から膝までが後ろへ、足首が前へずれた脚。長さの割合だけの計算では足の高さが合わない
function offsetLegRig() {
  const actor = new THREE.Group(), root = new THREE.Group();
  actor.add(root);
  const bone = (parent, x, y, z) => {
    const object = new THREE.Bone();
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  };
  const rig = {};
  for (const [side, x] of [['left', 0.1], ['right', -0.1]]) {
    const upper = bone(root, x, 0.7, 0), lower = bone(upper, 0, -0.3, 0.06), foot = bone(lower, 0, -0.32, -0.08);
    bone(foot, 0, -0.06, 0.1);
    for (const [part, object] of [['UpperLeg', upper], ['LowerLeg', lower]])
      rig[side + part] = { bone: object, axis: new THREE.Vector3(1, 0, 0), baseQuat: object.quaternion.clone() };
  }
  actor.updateMatrixWorld(true);
  const lowest = () => {
    actor.updateMatrixWorld(true);
    const foot = rig.leftLowerLeg.bone.children[0];
    return Math.min(foot.getWorldPosition(new THREE.Vector3()).y - 0.08, foot.children[0].getWorldPosition(new THREE.Vector3()).y - 0.02);
  };
  return { actor, root, rig, lowest };
}

test('関節の位置がずれたモデルでも、しゃがむと足が床に着く', () => {
  const { actor, root, rig, lowest } = offsetLegRig();
  for (const [crouch, deep] of [[0.5, 0], [1, 0], [1, 1]]) {
    applyBodyPose(0, 0, 0, 0, 0, 1 / 60, { actor, root, rig, hipY: 0.7, crouch, deep });
    assert.ok(Math.abs(lowest()) < 1e-3, `${crouch}・${deep}: ${lowest()}`);
  }
});

test('関節の位置がずれたモデルでも、椅子に座ると足が床に着く', () => {
  const { actor, root, rig, lowest } = offsetLegRig();
  for (const sitHeight of [0.6, 0.68, 0.75]) {
    actor.position.y = 0.7 * (sitHeight - 1);
    for (let i = 0; i < 5; i++) applyBodyPose(0, 0, 0, 0, 1, 1 / 60, { actor, root, rig, hipY: 0.7, sitHeight });
    assert.ok(Math.abs(lowest()) < 0.006, `${sitHeight}: ${lowest()}`);
  }
});
