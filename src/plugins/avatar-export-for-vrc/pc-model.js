// PC版のモデルを、VRChatのパフォーマンスランク「Good」に収まる形へ作り直す。
// 使わない衣装を除き、表情を持つ「Face」とそれ以外の「Body」の2つのメッシュにまとめる。
// メッシュごとの表示・非表示ができなくなるため、切り替える部品は、体の内側へ畳むモーフ（Hide …）で隠す
import { RANK_LIMITS } from './performance.js';
import { hideShape } from './plan.js';
import {
  addAtlas, addMaterial, buildAtlas, canvasImages, countTriangles, foldHidden, moveWeights, openVrm,
  planSprings, readParts, readTints, replaceMeshes, simplify, weightedBones
} from './model-parts.js';

export const PC_LIMITS = RANK_LIMITS.pc.Good;
const EFFECTS_SIZE = 1024;

// 骨ごとに、畳む先（最も近い人体の骨の関節）の位置を求める
function anchorsOf(model) {
  const human = new Set(model.extensions.VRM.humanoid.humanBones.map(({ node }) => node));
  const anchors = new Map();
  const visit = (index, origin, anchor) => {
    const { translation = [0, 0, 0], rotation = [0, 0, 0, 1], children = [] } = model.nodes[index];
    if (rotation.slice(0, 3).some((value) => Math.abs(value) > 1e-4)) throw new Error('VRChat export needs an unrotated VRM 0.x skeleton');
    const position = origin.map((value, k) => value + translation[k]);
    const next = human.has(index) || !anchor ? position : anchor;
    anchors.set(index, next);
    for (const child of children) visit(child, position, human.has(index) ? position : anchor);
  };
  for (const root of model.scenes[model.scene ?? 0].nodes) visit(root, [0, 0, 0], null);
  return anchors;
}

function addHideShape(part, anchors) {
  const delta = new Float32Array(part.position.length);
  for (let i = 0; i < part.position.length / 3; i++) {
    for (let k = 0; k < 3; k++) {
      let target = 0;
      let total = 0;
      for (let j = 0; j < 4; j++) {
        const weight = part.weights[i * 4 + j];
        if (!(weight > 0)) continue;
        target += anchors.get(part.joints[i * 4 + j])[k] * weight;
        total += weight;
      }
      delta[i * 3 + k] = total ? target / total - part.position[i * 3 + k] : 0;
    }
  }
  part.targets.set(hideShape(part.name), delta);
}

// 画像の幅と高さ（PNG・JPEG）
async function imageSize(blob) {
  const data = new DataView(await blob.arrayBuffer());
  if (data.getUint32(0) === 0x89504e47) return [data.getUint32(16), data.getUint32(20)];
  for (let at = 2; at < data.byteLength - 8 && data.getUint8(at) === 0xff; at += 2 + data.getUint16(at + 2)) {
    const marker = data.getUint8(at + 1);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [data.getUint16(at + 7), data.getUint16(at + 5)];
  }
  return [2048, 2048];
}

// 圧縮（1画素1バイト）と縮小版を含む絵と、圧縮しない色分けの絵の量（MB）
async function textureMegabytes(sizes, masks) {
  const larger = (size) => 2 ** Math.ceil(Math.log2(size));
  const pixels = sizes.reduce((sum, [width, height]) => sum + larger(width) * larger(height) * 4 / 3, 0);
  return (pixels + masks.reduce((sum, [width, height]) => sum + width * height * 4, 0)) / 2 ** 20;
}

// dropped: 使わないメッシュ / switched: 表示を切り替えるメッシュ / keep・bake: 残すモーフと焼き込むモーフ
// masks: 色を変えられる材質の名前 → 色分けの絵 / dryRun: 作り直さずに、性能の見込みだけを返す
export async function optimizeForPc(bytes, { dropped, switched, keep, bake, masks, images: codec = canvasImages, dryRun = false }) {
  const vrm = await openVrm(bytes);
  const { model } = vrm;
  const anchors = anchorsOf(model);
  const { parts: read, inverse, bindings } = readParts(model, vrm.readView, { skip: dropped, keep, bake });
  const { moved, links, physBones, physBoneColliders, counts } = planSprings(model, weightedBones(read), PC_LIMITS);
  const properties = model.extensions.VRM.materialProperties;
  const materials = new Set(read.map((part) => part.material));
  const nameOf = (material) => properties[material].name;
  // 色を変えない半透明の絵（頬の赤みや汗）は、1つの材質にまとめる
  const effects = new Set([...materials].filter((material) =>
    properties[material].floatProperties._BlendMode >= 2 && !masks.has(nameOf(material))));
  const { tints, opened, openedBy } = readTints(model, effects, bindings);
  const source = moveWeights(read, moved).filter((part) => !opened.has(part.material) || openedBy(part));
  // 表情の動く範囲だけを別のメッシュにして、残りの負荷を減らす
  const faceMaterials = new Set(source.filter(({ expressive }) => expressive).map(({ material }) => material));
  const plain = [...materials].filter((material) => !effects.has(material));
  const stats = {
    triangles: Math.min(countTriangles(source), PC_LIMITS.triangles),
    skinnedMeshes: Number(faceMaterials.size > 0) + Number(source.some(({ material }) => !faceMaterials.has(material))),
    materials: plain.length + Number(effects.size > 0), bones: weightedBones(source).size, ...counts,
    textureMegabytes: await textureMegabytes(
      [...(await Promise.all(plain.map((material) => imageSize(vrm.imageOf(material))))), ...(effects.size ? [[EFFECTS_SIZE, EFFECTS_SIZE]] : [])],
      await Promise.all(plain.filter((material) => masks.has(nameOf(material))).map((material) => imageSize(new Blob([masks.get(nameOf(material))])))))
  };
  if (dryRun) return { stats };

  const parts = simplify(source, PC_LIMITS.triangles);
  const effectParts = parts.filter((part) => effects.has(part.material));
  let effect = null;
  if (effectParts.length) {
    const images = new Map();
    for (const material of effects) images.set(material, await codec.decode(vrm.imageOf(material)));
    const texture = await addAtlas(vrm, buildAtlas(effectParts, images, tints, effects, EFFECTS_SIZE), 'Face Effects', codec);
    effect = addMaterial(vrm, { name: 'Face Effects', parts: effectParts, blend: true, texture });
    for (const part of effectParts) if (opened.has(part.material)) foldHidden(part, openedBy(part));
  }
  for (const part of parts) if (switched.has(part.name)) addHideShape(part, anchors);
  const meshes = [['Face', true], ['Body', false]].map(([name, face]) => {
    const members = parts.filter((part) => faceMaterials.has(part.material) === face);
    const slots = new Map();
    for (const part of members) {
      const material = effects.has(part.material) ? effect : part.material;
      slots.set(material, [...(slots.get(material) ?? []), part]);
    }
    return { name, primitives: [...slots].map(([material, list]) => ({ material, parts: list })) };
  }).filter(({ primitives }) => primitives.length);
  replaceMeshes(vrm, meshes, { inverse, bindings, moved, links, hides: new Set([...switched].map(hideShape)) });
  return { vrm: vrm.pack(), physBones, physBoneColliders, stats: { ...stats, triangles: countTriangles(parts) } };
}
