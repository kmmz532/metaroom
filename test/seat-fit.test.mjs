import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { applyBodyPose, chairLegs } from '../src/avatar/pose.js';
import { seatFit } from '../src/avatar/seat-fit.js';
import { measureSeatShape } from '../src/player/seat-edge.js';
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
  assert.ok(Math.abs(measureSeatShape(seat, actor).edge - 0.4) < 0.03);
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
  assert.equal(measureSeatShape(seat, actor).edge, undefined, '見えない物は座面とみなさない');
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

// 太さ radius の太ももと腰を持つ、スキン付きの脚
function skinnedLegs(radius) {
  const root = new THREE.Group();
  const bones = {};
  const bone = (name, parent, x, y) => {
    bones[name] = new THREE.Bone();
    bones[name].name = name;
    bones[name].position.set(x, y, 0);
    parent.add(bones[name]);
  };
  bone('hips', root, 0, 0.7);
  for (const [side, x] of [['left', 0.1], ['right', -0.1]]) {
    bone(`${side}UpperLeg`, bones.hips, x, 0);
    bone(`${side}LowerLeg`, bones[`${side}UpperLeg`], 0, -0.32);
    bone(`${side}Foot`, bones[`${side}LowerLeg`], 0, -0.3);
  }
  const list = Object.values(bones);
  const positions = [], indices = [], weights = [];
  for (const [side, x] of [['left', 0.1], ['right', -0.1]])
    for (let down = 0; down <= 0.3; down += 0.02)
      for (const z of [-radius, radius]) {
        positions.push(x, 0.7 - down, z);
        indices.push(list.indexOf(bones[`${side}UpperLeg`]), 0, 0, 0);
        weights.push(1, 0, 0, 0);
      }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(list));
  const rig = Object.fromEntries(list.map((object) => [object.name, { bone: object }]));
  return { root, rig };
}

test('腰の高さは、アバターの太ももの厚みから決まり、姿勢や拡大率に影響されない', () => {
  const lift = (body, hipY = 0.7) => seatFit({ ...body, hipY, height: 0.4 * hipY, reach: 0.4 }).lift;
  for (const radius of [0.05, 0.08]) {
    const body = skinnedLegs(radius);
    const expected = lift(body);
    assert.ok(Math.abs(expected - (radius - 0.01)) < 0.012, `厚み ${radius}: ${expected}`);
    body.rig.leftUpperLeg.bone.rotation.x = -1;
    assert.ok(Math.abs(lift(body) - expected) < 1e-6, '姿勢を変えても同じ');
    body.root.scale.setScalar(2);
    assert.ok(Math.abs(lift(body, 1.4) - (expected * 2 + 0.01)) < 0.012, '拡大すると比例して厚くなる');
  }
});

test('脚が届かない高さの座面では、太ももが前端に当たらないよう浅く腰掛ける', () => {
  const body = { ...skinnedLegs(0.07), hipY: 0.7 };
  const low = seatFit({ ...body, height: 0.28, reach: 0.4 });
  const high = seatFit({ ...body, height: 0.7, reach: 0.4 });
  assert.ok(high.inset < low.inset - 0.05, `${low.inset} → ${high.inset}`);
  assert.ok(high.lift < 0.12, `${high.lift}`);
});

test('クッションの膨らみの分も含めて座る', () => {
  const { actor, seat } = room();
  assert.ok(Math.abs(measureSeatShape({ ...seat, seatY: 0.42 }, actor).rise - 0.03) < 1e-6);
});

test('アバターの準備が終わる前に座っても、測れるようになったら座る高さを直す', () => {
  const { actor, seat } = room();
  const body = skinnedLegs(0.08);
  const mesh = body.root.children.find((child) => child.isSkinnedMesh);
  mesh.visible = false;
  const sitting = createSitting({
    actor, seats: () => [seat], hipY: () => 0.7, body: () => body,
    movement: { jumping: () => false, isProne: () => false, resolveCollisions: (pos) => { pos.x += 0.1; }, advanceGait: () => {} }
  });
  const run = () => { for (let t = 0; t < 4; t += 1 / 60) sitting.update(1 / 60, false); };
  actor.position.set(0, 0, 0.6);
  sitting.sitDown(seat);
  run();
  const early = actor.position.y;
  const { x } = sitting.state.front;
  mesh.visible = true;
  run();
  assert.equal(sitting.state.phase, 'seated');
  assert.ok(actor.position.y > early + 0.01, `${early} → ${actor.position.y}`);
  assert.equal(sitting.state.front.x, x, '立つ位置は、当たり判定で避けた位置のままにする');
});
