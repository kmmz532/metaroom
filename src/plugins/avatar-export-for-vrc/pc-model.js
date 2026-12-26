// PC版のモデルを、VRChatのパフォーマンスランク「Good」に収まる形へ作り直す。
// 使わない衣装を除き、表情を持つ「Face」とそれ以外の「Body」の2つのメッシュにまとめる。
// メッシュごとの表示・非表示ができなくなるため、切り替える部品は、体の内側へ畳むモーフ（Hide …）で隠す
import { RANK_LIMITS } from './performance.js';
import { hideShape } from './plan.js';
import {
  addAtlas, addHideShape, addMaterial, anchorsOf, buildAtlas, canvasImages, countTriangles, foldHidden, moveWeights, openVrm,
  planSprings, readParts, readTints, replaceMeshes, simplify, stackLayers, thinImage, weightedBones
} from './model-parts.js';
import { addGazeShapes } from './surprise.js';

export const PC_LIMITS = RANK_LIMITS.pc.Good;
const EFFECTS_SIZE = 1024;
// 濃さを調節できる表情と、その段階の数
const EFFECT_LEVELS = { blush: 5, pale: 3 };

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
// zoned: 色の部分を持つ材質の名前 / masks: VRChat内で色を変える材質の名前 → 色分けの絵 / dryRun: 作り直さずに、性能の見込みだけを返す
export async function optimizeForPc(bytes, { dropped, switched, keep, bake, zoned, masks, images: codec = canvasImages, dryRun = false }) {
  const vrm = await openVrm(bytes);
  const { model } = vrm;
  const anchors = anchorsOf(model);
  const { parts: read, inverse, bindings } = readParts(model, vrm.readView, { skip: dropped, keep, bake });
  const { moved, links, holders, physBones, physBoneColliders, counts } = planSprings(model, weightedBones(read), PC_LIMITS);
  const properties = model.extensions.VRM.materialProperties;
  const materials = new Set(read.map((part) => part.material));
  const nameOf = (material) => properties[material].name;
  // 色の部分を持たない半透明の絵（頬の赤みや汗）は、1つの材質にまとめる
  const effects = new Set([...materials].filter((material) =>
    properties[material].floatProperties._BlendMode >= 2 && !zoned.has(nameOf(material))));
  const { tints, opened, openedBy } = readTints(model, effects, bindings);
  const { parts: source, layers, divided } = stackLayers(
    moveWeights(read, moved).filter((part) => !opened.has(part.material) || openedBy(part)),
    { opened, openedBy, groups: model.extensions.VRM.blendShapeMaster?.blendShapeGroups ?? [], counts: EFFECT_LEVELS });
  // 表情の動く範囲だけを別のメッシュにして、残りの負荷を減らす
  const faceMaterials = new Set(source.filter(({ expressive }) => expressive).map(({ material }) => material));
  const plain = [...materials].filter((material) => !effects.has(material));
  const stats = {
    triangles: Math.min(countTriangles(source), PC_LIMITS.triangles),
    skinnedMeshes: Number(faceMaterials.size > 0) + Number(source.some(({ material }) => !faceMaterials.has(material))),
    materials: plain.length + Number(effects.size > 0), bones: weightedBones(source).size, ...counts,
    textureMegabytes: await textureMegabytes(
      [...(await Promise.all([
        ...plain.map((material) => vrm.imageOf(material)),
        ...plain.filter((material) => vrm.hasShadeImage(material)).map((material) => vrm.imageOf(material, '_ShadeTexture'))
      ].map(imageSize)))],
      await Promise.all(plain.filter((material) => masks.has(nameOf(material))).map((material) => imageSize(new Blob([masks.get(nameOf(material))]))))) +
      // 表情の絵は、縮小版を含めて圧縮しない
      (effects.size ? EFFECTS_SIZE ** 2 * 4 * 4 / 3 / 2 ** 20 : 0)
  };
  if (dryRun) return { stats };

  const parts = simplify(source, PC_LIMITS.triangles);
  const effectParts = parts.filter((part) => effects.has(part.material));
  let effect = null;
  if (effectParts.length) {
    const images = new Map();
    for (const material of effects) {
      const image = await codec.decode(vrm.imageOf(material));
      const count = divided.get(material);
      images.set(material, count ? thinImage(image, tints.get(material)[3], count) : image);
      if (count) tints.set(material, [...tints.get(material).slice(0, 3), 1]);
    }
    const texture = await addAtlas(vrm, buildAtlas(effectParts, images, tints, effects, EFFECTS_SIZE), 'Face Effects', codec);
    effect = addMaterial(vrm, { name: 'Face Effects', parts: effectParts, blend: true, texture });
    for (const part of effectParts) if (opened.has(part.material)) foldHidden(part, part.layer ?? openedBy(part));
  }
  for (const part of parts) {
    addGazeShapes(model, part, anchors);
    if (switched.has(part.name)) addHideShape(part, anchors);
  }
  const meshes = [['Face', true], ['Body', false]].map(([name, face]) => {
    const members = parts.filter((part) => faceMaterials.has(part.material) === face);
    const slots = new Map();
    for (const part of members) {
      const material = effects.has(part.material) ? effect : part.material;
      slots.set(material, [...(slots.get(material) ?? []), part]);
    }
    return { name, primitives: [...slots].map(([material, list]) => ({ material, parts: list })) };
  }).filter(({ primitives }) => primitives.length);
  replaceMeshes(vrm, meshes, { inverse, bindings, moved, links, holders, hides: new Set([...switched].map(hideShape)), layers });
  return { vrm: vrm.pack(), physBones, physBoneColliders, stats: { ...stats, triangles: countTriangles(parts) } };
}
