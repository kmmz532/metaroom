// 関節ごとの回転で指定する姿勢。エモートの定義の joints(t) が { 関節の名前: 回転 } を返す。
// 回転は、基準の姿勢（腕を下ろした直立）からの回転をアバター基準の軸（x は体の左、y は上、z は前）で表し、
// 子の関節は親の回転の上に重ねる。ボーンの軸の向きが違うモデルでも同じ姿勢になる
import * as THREE from 'three';

export const JOINT_NAMES = [
  'spine',
  'chest',
  'head',
  ...['left', 'right'].flatMap((side) =>
    ['UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg'].map((part) => side + part)
  ),
  'leftFoot',
  'rightFoot'
];

const IDENTITY = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpFoot = new THREE.Quaternion();
const SIDEWAYS = new THREE.Vector3(1, 0, 0);
const worldToBody = new THREE.Matrix4();
const ORIGIN = new THREE.Vector3();
const frames = new WeakMap(); // rig → { root, joints: Map(名前 → { bone, base, toBody, fromBody }), contacts }

// ボーンの子のうち、いちばん離れたもの（すねなら足首、足首ならつま先）。なければ null
export function childJoint(bone) {
  const from = bone.getWorldPosition(new THREE.Vector3());
  let best = null;
  let distance = 1e-8;
  for (const child of bone.children) {
    if (child.isMesh) continue;
    const d = child.getWorldPosition(tmpV).distanceToSquared(from);
    if (d > distance) [best, distance] = [child, d];
  }
  return best;
}

function jointBones(rig) {
  const bones = new Map();
  const add = (name, bone, base) => bone && bones.set(name, { bone, base: base.clone() });
  for (const name of [...JOINT_NAMES, 'neck']) {
    const entry = rig[name];
    if (entry?.isObject3D) add(name, entry, entry.quaternion);
    else add(name, entry?.bone, entry?.baseQuat ?? IDENTITY);
  }
  for (const side of ['left', 'right']) {
    const foot = bones.has(`${side}LowerLeg`) && childJoint(bones.get(`${side}LowerLeg`).bone);
    if (foot) add(`${side}Foot`, foot, foot.quaternion);
  }
  // 背骨のないアバター（箱を組み合わせたもの）は、胴体全体を曲げる
  if (!bones.has('spine')) add('spine', rig.torsoPivot, IDENTITY);
  return bones;
}

// 体の表面から関節までの距離（脚の長さに対する割合）
const THICKNESS = { UpperLeg: 0.13, LowerLeg: 0.07, LowerArm: 0.05, Hand: 0.06, head: 0.1 };
export const MIN_HIP_HEIGHT = THICKNESS.UpperLeg;

// アバターの座標系での高さ
function heightOf(root, { bone, offset }) {
  bone.updateWorldMatrix(true, false);
  return tmpV.copy(offset).applyMatrix4(bone.matrixWorld).applyMatrix4(worldToBody).y * root.scale.y;
}
// アバターの原点を支点に、体全体を tilt だけ前へ倒したときの高さ
function tiltedHeightOf(root, contact, tilt) {
  const y = heightOf(root, contact);
  return y * Math.cos(tilt) - tmpV.z * root.scale.z * Math.sin(tilt);
}

// 床に着く点 [{ bone, offset: ボーンの座標系での位置, thickness か rest: 基準の姿勢での高さ }]
function floorContacts(joints, root) {
  const contacts = [];
  for (const [name, { bone }] of joints) {
    const thickness = THICKNESS[name.replace(/^(left|right)/, '')];
    if (thickness) contacts.push({ bone, offset: ORIGIN, thickness, leg: name.endsWith('Leg') });
  }
  // 足首とつま先は、基準の姿勢での高さを床に着いた高さとする
  const posed = [...joints.values()].map(({ bone, base }) => [bone, bone.quaternion.clone(), base]);
  for (const [bone, , base] of posed) bone.quaternion.copy(base);
  root.updateWorldMatrix(true, true);
  worldToBody.copy(root.matrixWorld).invert();
  for (const side of ['left', 'right']) {
    const [upper, lower, foot] = ['UpperLeg', 'LowerLeg', 'Foot'].map((part) => joints.get(side + part)?.bone);
    if (!upper || !lower) continue;
    const add = (bone, offset = ORIGIN) =>
      contacts.push({ bone, offset, rest: Math.max(0, heightOf(root, { bone, offset })), leg: true, lying: 0.05 });
    if (foot) {
      add(foot);
      const toe = childJoint(foot);
      if (toe) add(toe);
    } else {
      // 足首がなければ、すねは太ももと同じ長さとみなす
      const knee = lower.getWorldPosition(new THREE.Vector3());
      const end = knee.clone().multiplyScalar(2).sub(upper.getWorldPosition(new THREE.Vector3()));
      add(lower, lower.worldToLocal(end));
    }
  }
  for (const [bone, rotation] of posed) bone.quaternion.copy(rotation);
  root.updateWorldMatrix(false, true);
  return contacts;
}

function jointFrames(rig, root) {
  const cached = frames.get(rig);
  if (cached?.root === root) return cached.joints;
  const joints = jointBones(rig);
  const bases = new Map([...joints.values()].map(({ bone, base }) => [bone, base]));
  for (const joint of joints.values()) {
    // 基準の姿勢での、親の座標系からアバターの座標系への変換（位置は不要）
    const toBody = new THREE.Matrix4();
    for (let node = joint.bone.parent; node && node !== root; node = node.parent)
      toBody.premultiply(tmpM.compose(ORIGIN, bases.get(node) ?? node.quaternion, node.scale));
    joint.toBody = toBody;
    joint.fromBody = toBody.clone().invert();
  }
  frames.set(rig, { root, joints, contacts: floorContacts(joints, root) });
  return joints;
}

// 今のボーンの向きを、基準の姿勢からの回転として読み取る
export function readJoint(rig, root, name, target = new THREE.Quaternion()) {
  const joint = jointFrames(rig, root).get(name);
  if (!joint) return target.identity();
  tmpQ.copy(joint.base).invert().premultiply(joint.bone.quaternion);
  tmpM.makeRotationFromQuaternion(tmpQ).premultiply(joint.toBody).multiply(joint.fromBody);
  return target.setFromRotationMatrix(tmpM).normalize();
}

function rotateJoint(joint, rotation, weight) {
  if (!joint || weight <= 0) return;
  tmpM.makeRotationFromQuaternion(rotation).premultiply(joint.fromBody).multiply(joint.toBody);
  tmpQ.setFromRotationMatrix(tmpM).normalize().multiply(joint.base);
  joint.bone.quaternion.slerp(tmpQ, Math.min(1, weight));
}

// 足首を、体の左右の軸まわりに回す（正の向きでつま先が下がる）
export function pitchFoot(rig, root, side, angle) {
  rotateJoint(jointFrames(rig, root).get(`${side}Foot`), tmpFoot.setFromAxisAngle(SIDEWAYS, angle), 1);
}

// 足首とつま先のうち、低いほうの足が基準の姿勢（直立）より上がっている高さ（m）。曲げた脚に合わせて体を下げる量に使う。
// tilt は、股関節（高さ hipY）を支点に体全体を前へ倒す角度
export function footLift(rig, root, tilt = 0, hipY = 0) {
  jointFrames(rig, root);
  root.updateWorldMatrix(true, false);
  worldToBody.copy(root.matrixWorld).invert();
  let lowest = Number.POSITIVE_INFINITY;
  for (const contact of frames.get(rig).contacts)
    if (contact.rest !== undefined) lowest = Math.min(lowest, tiltedHeightOf(root, contact, tilt) - contact.rest);
  return Number.isFinite(lowest) ? lowest + hipY * (1 - Math.cos(tilt)) : null;
}

// 体を tilt だけ前へ倒したとき、腰と脚のいちばん低い部分が床に着く root の高さ
export function lyingHeight(rig, root, tilt, hipY) {
  jointFrames(rig, root);
  root.updateWorldMatrix(true, false);
  worldToBody.copy(root.matrixWorld).invert();
  let lowest = Number.POSITIVE_INFINITY;
  for (const contact of frames.get(rig).contacts)
    if (contact.leg) lowest = Math.min(lowest, tiltedHeightOf(root, contact, tilt) - (contact.lying ?? contact.thickness) * hipY);
  return Number.isFinite(lowest) ? -lowest : null;
}

// 手首と足首はほかの姿勢の計算では動かさないため、毎フレーム、先に基準へ戻す
export function resetExtremities(rig) {
  const joints = frames.get(rig)?.joints;
  for (const name of ['leftHand', 'rightHand', 'leftFoot', 'rightFoot']) {
    const joint = joints?.get(name);
    if (joint) joint.bone.quaternion.copy(joint.base);
  }
}

// 首と頭以外の関節を動かし、体のいちばん低い部分が床に着く高さに置く。
// hipY: 立っているときの股関節の高さ / legWeight: 脚を動かす割合（歩いているとき・座っているときは小さくする）。
// エモートの定義の offset(t) が [左, 上, 前]（hipY に対する割合）を返すと、体をその分だけずらす
export function applyJointPose(rig, root, emote, hipY, legWeight = 1) {
  const pose = emote?.def?.joints?.(emote.t);
  if (!pose) return;
  const joints = jointFrames(rig, root);
  for (const name of JOINT_NAMES) {
    if (name === 'head' || !pose[name]) continue;
    rotateJoint(joints.get(name), pose[name], emote.blend * (/(Leg|Foot)$/.test(name) ? legWeight : 1));
  }
  const weight = emote.blend * legWeight;
  if (weight <= 0) return;
  root.updateWorldMatrix(true, false);
  worldToBody.copy(root.matrixWorld).invert();
  let lowest = Number.POSITIVE_INFINITY;
  for (const contact of frames.get(rig).contacts)
    lowest = Math.min(lowest, heightOf(root, contact) - (contact.rest ?? contact.thickness * hipY));
  const [x, y, z] = emote.def.offset?.(emote.t) ?? [0, 0, 0];
  root.position.x += x * hipY * weight;
  root.position.z += z * hipY * weight;
  if (Number.isFinite(lowest)) root.position.y = THREE.MathUtils.lerp(root.position.y, y * hipY - lowest, weight);
}

// 首と頭を動かす。首の向き（カメラの方を見るなど）を反映した後に呼ぶ
const part = new THREE.Quaternion();
export function applyHeadPose(rig, root, emote) {
  const rotation = emote?.def?.joints?.(emote.t).head;
  if (!rotation) return;
  const joints = jointFrames(rig, root);
  const neck = joints.get('neck');
  const head = joints.get('head');
  const share = neck && head ? 0.4 : 1;
  rotateJoint(neck, part.copy(IDENTITY).slerp(rotation, share), emote.blend);
  rotateJoint(head, part.copy(IDENTITY).slerp(rotation, neck ? 0.6 : 1), emote.blend);
}
