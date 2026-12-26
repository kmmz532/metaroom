// 椅子に座ったときに尻と太ももが座面へ沈まない腰の位置を、アバターの実際の形から求める
import * as THREE from 'three';
import { chairLegs, isShown, legShare, skinBone } from './pose.js';

const SOFT = 0.01; // 体重で沈む分（m）
const MOST = 0.2; // 上限（立ったときの股関節の高さに対する割合）。垂れた長い裾で体が浮くことを防ぐ
const FLOAT = 0.015; // 太ももが前端に当たるときに、尻が座面から浮いてよい高さ（m）
const SHALLOW = 0.07; // 最も浅く腰掛けたときの、前端から股関節までの距離（同上）
const ROUNDS = 3; // 股関節の高さと太ももの角度は互いに影響するため、繰り返して求める

// 尻と太ももの頂点を、股関節から見た位置で集める。down は下、ahead は前（いずれも立った姿勢での m）。
// 太ももの骨に付く分（thigh）は座ると前へ回り、腰の骨に付く分（pelvis）は回らない
function contactPoints(rig, root) {
  const [left, right] = [rig.leftUpperLeg, rig.rightUpperLeg].map((joint) => skinBone(joint, root));
  const knee = skinBone(rig.leftLowerLeg, root);
  const hips = left?.parent;
  const points = [];
  if (!left || !right || !knee || !hips || right.parent !== hips) return points;
  const at = new THREE.Vector3(), scale = new THREE.Vector3(), vertex = new THREE.Vector3();
  root.updateWorldMatrix(true, true);
  root.traverse((mesh) => {
    if (!mesh.isSkinnedMesh || !isShown(mesh, root)) return;
    const { bones, boneInverses } = mesh.skeleton;
    const jointOf = (bone) => at.setFromMatrixPosition(boneInverses[bones.indexOf(bone)].clone().invert()).clone();
    if ([left, right, knee].some((bone) => !bones.includes(bone))) return;
    // 立った姿勢での体の軸
    const hip = jointOf(left);
    const across = hip.clone().sub(jointOf(right)).normalize();
    const up = hip.clone().sub(jointOf(knee));
    up.addScaledVector(across, -up.dot(across)).normalize();
    const forward = across.clone().cross(up);
    // 骨ごとの、頂点の位置を股関節から見た位置へ直す方法
    const frames = new Map();
    for (const [bone, upper] of [[left, null], [right, null], [hips, left]]) {
      const index = bones.indexOf(bone);
      if (index < 0) continue;
      const inverse = boneInverses[index];
      bone.getWorldScale(scale);
      frames.set(index, {
        inverse, scale: scale.clone(), thigh: !upper,
        origin: upper ? upper.position.clone() : new THREE.Vector3(),
        up: up.clone().transformDirection(inverse), forward: forward.clone().transformDirection(inverse)
      });
    }
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const point = { thighDown: 0, thighAhead: 0, pelvisDown: 0, pelvisAhead: 0 };
      let total = 0;
      for (let k = 0; k < 4; k++) {
        const weight = skinWeight.getComponent(i, k);
        const frame = weight > 0 && frames.get(skinIndex.getComponent(i, k));
        if (!frame) continue;
        THREE.Mesh.prototype.getVertexPosition.call(mesh, i, vertex);
        vertex.applyMatrix4(mesh.bindMatrix).applyMatrix4(frame.inverse).sub(frame.origin).multiply(frame.scale);
        const part = frame.thigh ? 'thigh' : 'pelvis';
        point[`${part}Down`] -= vertex.dot(frame.up) * weight;
        point[`${part}Ahead`] += vertex.dot(frame.forward) * weight;
        total += weight;
      }
      if (total < 0.7) continue;
      for (const key in point) point[key] /= total;
      points.push(point);
    }
  });
  return points;
}

// 腰を置く位置 { lift, inset, measured } を返す。measured は、体の形から求めたら true、見積もりなら false。lift は座面から股関節までの高さ（m）、inset は股関節から座面の前端までの距離（m）。
// 太ももが下へ傾くときは、太ももが前端に当たって尻が浮くことのないよう、浅く腰掛ける位置を選ぶ。
//   height: 床から座面までの高さ（m） / reach: 座面の前端までの距離の上限（m）。前端がなければ省略する
export function seatFit({ rig, root, hipY, height, reach = Infinity }) {
  const deepest = Math.min(reach, Math.max(0.04, hipY * 0.28)); // 膝が前端より先に出る距離
  const guess = { lift: Math.max(0.035, hipY * 0.09), inset: deepest, measured: false };
  const points = rig && root ? contactPoints(rig, root) : [];
  if (!points.length) return guess;
  // 太ももの角度が hip のとき、前端より内側で最も低い点の、股関節からの深さ
  const depth = (hip, inset) => {
    const [sin, cos] = [Math.sin(hip), Math.cos(hip)];
    let lowest = 0;
    for (const { thighDown, thighAhead, pelvisDown, pelvisAhead } of points)
      if (thighDown * sin + thighAhead * cos + pelvisAhead <= inset)
        lowest = Math.max(lowest, thighDown * cos - thighAhead * sin + pelvisDown);
    return lowest;
  };
  const shallowest = Math.min(deepest, hipY * SHALLOW);
  const flat = depth(Math.PI / 2, Infinity); // 太ももを水平にしたときの厚み
  let { lift, inset } = guess;
  for (let round = 0; round < ROUNDS; round++) {
    const { hip } = chairLegs((height + lift) / hipY, legShare(rig, hipY));
    inset = reach === Infinity ? Infinity : deepest;
    while (inset !== Infinity && inset > shallowest && depth(hip, inset) > flat + FLOAT) inset = Math.max(shallowest, inset - 0.01);
    lift = THREE.MathUtils.clamp(depth(hip, inset) - SOFT, 0.035, hipY * MOST);
  }
  return { lift, inset: Math.min(inset, deepest), measured: true };
}
