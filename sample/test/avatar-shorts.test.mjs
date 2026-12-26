// 標準アバターのズボンと袴が、脚を曲げても裂けたりとがったりせず、肌がはみ出さないことを確かめる
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as THREE from 'three';

const ARRAYS = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

async function load(id) {
  const file = await readFile(new URL(`../avatars/${id}.vrm`, import.meta.url));
  const length = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + length));
  const bin = file.subarray(28 + length);
  const read = (index) => {
    const { bufferView, byteOffset = 0, componentType, count, type } = json.accessors[index];
    const start = (json.bufferViews[bufferView].byteOffset ?? 0) + byteOffset;
    const Type = ARRAYS[componentType];
    const values = new Type(new Uint8Array(bin.subarray(start, start + count * SIZES[type] * Type.BYTES_PER_ELEMENT)).buffer);
    return Array.from({ length: count }, (_, i) => Array.from(values.subarray(i * SIZES[type], (i + 1) * SIZES[type])));
  };
  const parents = new Map(json.nodes.flatMap(({ children = [] }, i) => children.map((child) => [child, i])));
  const jointAt = (name) => {
    const at = new THREE.Vector3();
    for (let i = json.nodes.findIndex((node) => node.name === name); i !== undefined; i = parents.get(i))
      at.add(new THREE.Vector3(...(json.nodes[i].translation ?? [0, 0, 0])));
    return at;
  };
  const mesh = (name) => {
    const node = json.nodes.find((item) => item.name === name && item.mesh !== undefined);
    const { attributes, indices } = json.meshes[node.mesh].primitives[0];
    const joints = json.skins[node.skin].joints.map((i) => json.nodes[i].name);
    const weights = read(attributes.WEIGHTS_0);
    return {
      points: read(attributes.POSITION).map((p) => new THREE.Vector3(...p)),
      influences: read(attributes.JOINTS_0).map((row, i) => {
        const total = weights[i].reduce((a, b) => a + b, 0);
        return row.map((joint, k) => [joints[joint], weights[i][k] / total]).filter(([, weight]) => weight > 0);
      }),
      index: read(indices).flat()
    };
  };
  return { json, mesh, hips: { Left: jointAt('LeftUpperLeg'), Right: jointAt('RightUpperLeg') },
    knees: { Left: jointAt('LeftLowerLeg'), Right: jointAt('RightLowerLeg') } };
}

// 脚を前へ left・right 度、外へ out 度動かしたときの頂点の位置。膝は脚の上げ方に合わせて曲げる
function pose({ points, influences }, { hips, knees }, [left, right, out]) {
  const knee = (bend) => new THREE.Matrix4().makeRotationX((bend >= 88 ? -88 : bend > 45 ? -bend * 0.9 : bend > 0 ? -10 : -25) * THREE.MathUtils.DEG2RAD);
  const bends = { Left: knee(left), Right: knee(right) };
  const turn = (bend, side) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(bend * THREE.MathUtils.DEG2RAD, 0, side * THREE.MathUtils.DEG2RAD));
  const turns = { Left: turn(left, out), Right: turn(right, -out) };
  return points.map((point, i) => {
    const result = new THREE.Vector3();
    for (const [joint, weight] of influences[i]) {
      const side = /^(Left|Right)/.exec(joint)?.[1];
      const moved = point.clone();
      if (/Lower|Foot|Toe/.test(joint)) moved.sub(knees[side]).applyMatrix4(bends[side]).add(knees[side]);
      if (side) moved.sub(hips[side]).applyMatrix4(turns[side]).add(hips[side]);
      result.addScaledVector(moved, weight);
    }
    return result;
  });
}

// 点を囲む度合い（内側なら1、外側なら0に近い）
function enclosure(point, points, index) {
  let sum = 0;
  const [a, b, c, cross] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  for (let i = 0; i < index.length; i += 3) {
    [a, b, c].forEach((v, k) => v.subVectors(points[index[i + k]], point));
    const [la, lb, lc] = [a.length(), b.length(), c.length()];
    sum += 2 * Math.atan2(a.dot(cross.crossVectors(b, c)), la * lb * lc + a.dot(b) * lc + b.dot(c) * la + c.dot(a) * lb);
  }
  return Math.abs(sum) / (4 * Math.PI);
}

const GARMENTS = [
  { name: 'Shorts', skins: ['Legs', 'Torso'], from: 0.475, to: 0.69, stretch: 2.2 },
  { name: 'Hakama Pants', skins: ['Legs'], from: 0.27, to: Infinity, stretch: 3 }
];

for (const id of ['pixel', 'voxel', 'kernel', 'shell']) {
  for (const { name, skins: covered, from, to, stretch: limit } of GARMENTS)
    test(`${id} の ${name} は、脚を曲げても伸びすぎず、肌がはみ出さない`, async () => {
      const model = await load(id);
      const garment = model.mesh(name);
      const skins = covered.map(model.mesh);
      for (const angles of [[0, 0, 0], [35, -14, 0], [60, 60, 18], [90, 90, 0], [125, 125, 0]]) {
        const cloth = pose(garment, model, angles);
        const stretch = [];
        for (let i = 0; i < garment.index.length; i++) {
          const [a, b] = [garment.index[i], garment.index[i % 3 === 2 ? i - 2 : i + 1]];
          const length = garment.points[a].distanceTo(garment.points[b]);
          if (length > 0.004) stretch.push(cloth[a].distanceTo(cloth[b]) / length);
        }
        stretch.sort((a, b) => a - b);
        const most = stretch[Math.floor(stretch.length * 0.99)];
        assert.ok(most < limit, `${angles}: 布が ${most.toFixed(1)} 倍に伸びる`);
        for (const skin of skins) {
          const outside = pose(skin, model, angles).filter((point, i) =>
            skin.points[i].y > from && skin.points[i].y < to && enclosure(point, cloth, garment.index) < 0.35);
          assert.equal(outside.length, 0, `${angles}: 肌がはみ出す`);
        }
      }
    });

  test(`${id} の袴ズボンはスカートの揺れに引かれず、後ろ髪は背中と両腕に当たる`, async () => {
    const { json, mesh } = await load(id);
    const pulled = mesh('Hakama Pants').influences.flat().filter(([joint]) => joint.startsWith('Skirt'));
    assert.equal(pulled.length, 0);
    const { boneGroups, colliderGroups } = json.extensions.VRM.secondaryAnimation;
    const hair = boneGroups.find(({ comment }) => comment.startsWith('Hair (Back'));
    const nodes = new Set(hair.colliderGroups.map((index) => json.nodes[colliderGroups[index].node].name));
    for (const name of ['Chest', 'Spine', 'Hips', 'LeftUpperArm', 'RightUpperArm', 'LeftLowerArm', 'RightLowerArm'])
      assert.ok(nodes.has(name), name);
  });
}
