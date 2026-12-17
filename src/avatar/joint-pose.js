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
  )
];

const IDENTITY = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const ORIGIN = new THREE.Vector3();
const frames = new WeakMap(); // rig → { root, joints: Map(名前 → { bone, base, toBody, fromBody }) }

function jointBones(rig) {
  const bones = new Map();
  const add = (name, bone, base) => bone && bones.set(name, { bone, base: base.clone() });
  for (const name of [...JOINT_NAMES, 'neck']) {
    const entry = rig[name];
    if (entry?.isObject3D) add(name, entry, entry.quaternion);
    else add(name, entry?.bone, entry?.baseQuat ?? IDENTITY);
  }
  // 背骨のないアバター（箱を組み合わせたもの）は、胴体全体を曲げる
  if (!bones.has('spine')) add('spine', rig.torsoPivot, IDENTITY);
  return bones;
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
  frames.set(rig, { root, joints });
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

// 手首はほかの姿勢の計算では動かさないため、毎フレーム、先に基準へ戻す
export function resetHands(rig) {
  const joints = frames.get(rig)?.joints;
  for (const name of ['leftHand', 'rightHand']) {
    const joint = joints?.get(name);
    if (joint) joint.bone.quaternion.copy(joint.base);
  }
}

// 立っているときの股関節から足首までの高さ（脚の長さに対する割合）。太ももとすねは同じ長さとみなす
function legHeight(pose, side) {
  const upper = pose[`${side}UpperLeg`] ?? IDENTITY;
  const height = -tmpV.set(0, -0.5, 0).applyQuaternion(upper).y;
  const lower = tmpV.set(0, -0.5, 0).applyQuaternion(pose[`${side}LowerLeg`] ?? IDENTITY);
  return height - lower.applyQuaternion(upper).y;
}

// 首と頭以外の関節を動かす。legWeight は脚を動かす割合（歩いているとき・座っているときは小さくする）。
// 戻り値は、低い方の足が床に着くように体を下げる量（脚の長さに対する割合）
export function applyJointPose(rig, root, emote, legWeight = 1) {
  const pose = emote?.def?.joints?.(emote.t);
  if (!pose) return 0;
  const joints = jointFrames(rig, root);
  for (const name of JOINT_NAMES) {
    if (name === 'head' || !pose[name]) continue;
    rotateJoint(joints.get(name), pose[name], emote.blend * (name.endsWith('Leg') ? legWeight : 1));
  }
  // 脚を前へ投げ出したときも、お尻が床に埋まらない高さに留める
  const height = Math.max(0.14, legHeight(pose, 'left'), legHeight(pose, 'right'));
  return (1 - height) * emote.blend * legWeight;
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
