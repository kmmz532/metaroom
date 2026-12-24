// MetaRoom のエモートを、VRChat 向けの人型アニメーションの元になる骨の動きに変換する。
// 画面で再生するときと同じ姿勢の計算を VRM の骨に適用し、コマごとの骨の回転と腰の位置を書き出す。
// 人型の筋肉の値への変換は、Unity 側（MetaroomVrcExporter.cs）が行う
import { VRMHumanoid } from '@pixiv/three-vrm';
import { setupNaturalPoseAndBones } from '@metaroom/avatar/avatar-bones.js';
import * as THREE from 'three';
import { applyHeadPose } from '../../avatar/joint-pose.js';
import { applyBodyPose, emoteBlend } from '../../avatar/pose.js';

const FPS = 30;
const MAX_FRAMES = 120;
// VRM 0.x の親指の名前は、VRM 1.0（three-vrm）と1つずつずれている
const THUMB = { Proximal: 'ThumbMetacarpal', Intermediate: 'ThumbProximal' };
const round = (value) => Math.round(value * 1e5) / 1e5;

// VRM 0.x のノードから、骨だけの体を作る。actor は前が +Z の体の向き、root は姿勢で動く表示
function createBody(model) {
  const nodes = model.nodes.map(({ name = '', translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1] }) => {
    const node = new THREE.Bone();
    node.name = name;
    node.position.fromArray(translation);
    node.quaternion.fromArray(rotation);
    node.scale.fromArray(scale);
    return node;
  });
  for (const [i, { children = [] }] of model.nodes.entries()) for (const child of children) nodes[i].add(nodes[child]);
  const scene = new THREE.Group();
  scene.add(...nodes.filter(({ parent }) => !parent));
  const root = new THREE.Group();
  const actor = new THREE.Group();
  actor.add(root.add(scene));
  actor.updateMatrixWorld(true);
  const bones = Object.fromEntries(model.extensions.VRM.humanoid.humanBones.map(({ bone, node }) =>
    [bone.replace(/Thumb(Proximal|Intermediate)$/, (_, part) => THUMB[part]), { node: nodes[node] }]));
  const humanoid = new VRMHumanoid(bones);
  scene.add(humanoid.normalizedHumanBonesRoot);
  // VRM 0.x は後ろ（-Z）を向いている。正規化した骨は回す前の向きを基準に作るため、VRMHumanoid の作成後に回す
  scene.rotation.y = Math.PI;
  actor.updateMatrixWorld(true);
  const rig = setupNaturalPoseAndBones(scene, { humanoid });
  const hips = bones.hips.node;
  const hipY = hips.getWorldPosition(new THREE.Vector3()).y;
  return { actor, root, humanoid, rig, hips, hipY, bones: Object.values(bones).map(({ node }) => node) };
}

// emotes: [{ id, label, def }]。def は 'emote' レジストリの定義。
// def.period（秒）があれば、その長さを継ぎ目なく繰り返す。なければ、立った姿勢から始めて立った姿勢で終わる1回分を繰り返す
export function bakeEmotes(model, emotes) {
  if (!emotes.length) return { emoteBones: [], emotes: [] };
  const { actor, root, humanoid, rig, hips, hipY, bones } = createBody(model);
  const matrix = new THREE.Matrix4();
  const parent = new THREE.Matrix4();
  hips.parent.updateWorldMatrix(true, false);
  const restParent = hips.parent.matrixWorld.clone().invert();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  return {
    emoteBones: bones.map(({ name }) => name),
    emotes: emotes.map(({ id, label, def }) => {
      const duration = def.period ?? def.duration;
      const steps = Math.max(1, Math.min(MAX_FRAMES, Math.round(duration * FPS)));
      const rotations = [];
      const hipPositions = [];
      for (let i = 0; i <= steps; i++) {
        // 最後のコマは最初のコマと同じにして、繰り返しの継ぎ目をなくす
        const t = (def.period ? i % steps : i) * duration / steps;
        const emote = { id, def, t, params: null, blend: def.period ? 1 : emoteBlend(def, t) };
        for (const joint of [rig.neck, rig.head]) joint?.bone.quaternion.copy(joint.baseQuat);
        applyBodyPose(0, 0, 0, 0, 0, 0, { root, actor, rig, emote, hipY });
        applyHeadPose(rig, root, emote);
        humanoid.update();
        actor.updateMatrixWorld(true);
        // 体全体のずれは腰の骨に移す。VRChat ではアバターの根元を動かせないため
        parent.multiplyMatrices(restParent, hips.parent.matrixWorld);
        matrix.multiplyMatrices(parent, hips.matrix).decompose(position, rotation, scale);
        hipPositions.push(...position.toArray().map(round));
        for (const bone of bones) rotations.push(...(bone === hips ? rotation : bone.quaternion).toArray().map(round));
      }
      return { id, label, duration, rotations, hipPositions };
    })
  };
}
