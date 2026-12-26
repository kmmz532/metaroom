// Quest版のモデルを、VRChatのモバイル向けパフォーマンスランク「Medium」に収まる形へ作り直す。
// 見た目を焼き込んだ VRM 0.x（vrm-export.js の出力）を受け取り、次の処理を行う。
//   - 揺れる骨を束ね、不要になった骨の重みを残る骨へ移す
//   - 切り抜き（cutout）を実際の形に切り、面を減らし、1つのメッシュにまとめる
//   - 切り替える部品に、体の内側へ畳むモーフ（Hide …）を付ける
//   - テクスチャを1枚に並べ直し、材質を不透明・半透明の2つにする
import { RANK_LIMITS } from './performance.js';
import {
  addAtlas, addHideShape, addMaterial, anchorsOf, buildAtlas, canvasImages, countTriangles, cutTransparent, foldHidden, moveWeights, openVrm,
  planSprings, readParts, readTints, replaceMeshes, simplify, weightedBones
} from './model-parts.js';
import { addGazeShapes } from './surprise.js';

export const QUEST_LIMITS = RANK_LIMITS.quest.Medium;
const ATLAS_SIZE = 2048;

// 服などのすぐ下にあり、外から見えない面を除く。面を減らしたときに下の肌が突き抜けることも防ぐ。
// 揺れる髪のように別々に動くものの下は残すため、同じ骨に付く面だけを覆いとみなす。
// 外せる服（switched）の下は、外したときに見えるため除かない
function removeCovered(parts, transparent, switched) {
  const REACH = 0.015;
  const LOOSE = 0.03; // ゆとりのある服の下は、除かずに重なりの枚数だけ内側へ寄せる
  const SINK = 0.004;
  const MAX_LAYERS = 3; // 同時に着ない服の重なりで、寄せすぎない
  const START = 0.00002;
  const cellOf = (value) => Math.floor(value / REACH);
  const grid = new Map();
  const jointsOf = (part, vertex) => {
    const strong = [];
    for (let k = 0; k < 4; k++) if (part.weights[vertex * 4 + k] >= 0.2) strong.push(part.joints[vertex * 4 + k]);
    return strong;
  };
  const point = (part, vertex) => [0, 1, 2].map((k) => part.position[vertex * 3 + k]);
  const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (const part of parts) {
    if (transparent.has(part.material)) continue;
    for (let i = 0; i < part.indices.length; i += 3) {
      const vertices = [part.indices[i], part.indices[i + 1], part.indices[i + 2]];
      const corners = vertices.map((vertex) => point(part, vertex));
      const [from, to] = [Math.min, Math.max].map((pick) => [0, 1, 2].map((k) => cellOf(pick(...corners.map((corner) => corner[k])))));
      const entry = { part, a: corners[0], u: subtract(corners[1], corners[0]), v: subtract(corners[2], corners[0]),
        joints: new Set(vertices.flatMap((vertex) => jointsOf(part, vertex))) };
      for (let x = from[0]; x <= to[0]; x++)
        for (let y = from[1]; y <= to[1]; y++)
          for (let z = from[2]; z <= to[2]; z++) {
            const key = `${x},${y},${z}`;
            if (!grid.has(key)) grid.set(key, []);
            grid.get(key).push(entry);
          }
    }
  }
  const hits = (entry, origin, direction, reach) => {
    const h = cross(direction, entry.v);
    const scale = dot(entry.u, h);
    if (Math.abs(scale) < 1e-14) return false;
    const offset = subtract(origin, entry.a);
    const u = dot(offset, h) / scale;
    if (u < 0 || u > 1) return false;
    const q = cross(offset, entry.u);
    const v = dot(direction, q) / scale;
    if (v < 0 || u + v > 1) return false;
    const distance = dot(entry.v, q) / scale;
    return distance > START && distance < reach;
  };
  return parts.map((part) => {
    if (part.targets.size) return part; // 顔は表情で動く
    const covered = new Map();
    const isCovered = (vertex) => {
      if (!covered.has(vertex)) covered.set(vertex, coversOf(vertex, REACH, true) > 0);
      return covered.get(vertex);
    };
    const coversOf = (vertex, reach, fixedOnly = false) => {
      const origin = point(part, vertex);
      const direction = [0, 1, 2].map((k) => part.normal[vertex * 3 + k]);
      const joints = jointsOf(part, vertex);
      const end = origin.map((value, k) => value + direction[k] * reach);
      const [from, to] = [Math.min, Math.max].map((pick) => [0, 1, 2].map((k) => cellOf(pick(origin[k], end[k]))));
      const covers = new Set();
      for (let x = from[0]; x <= to[0]; x++)
        for (let y = from[1]; y <= to[1]; y++)
          for (let z = from[2]; z <= to[2]; z++)
            for (const entry of grid.get(`${x},${y},${z}`) ?? [])
              if (entry.part !== part && !(fixedOnly && switched.has(entry.part.name)) && !covers.has(entry.part) && joints.some((joint) => entry.joints.has(joint)) &&
                hits(entry, origin, direction, reach)) covers.add(entry.part);
      return covers.size;
    };
    // 覆いの縁から斜めに見えるため、見える面に接する面も残す。絵の継ぎ目で分かれた頂点は位置でつなぐ
    const place = (vertex) => point(part, vertex).map((value) => Math.round(value * 1e5)).join();
    const triangles = [];
    for (let i = 0; i < part.indices.length; i += 3) triangles.push([part.indices[i], part.indices[i + 1], part.indices[i + 2]]);
    const seen = new Set();
    for (const triangle of triangles) if (!triangle.every(isCovered)) for (const vertex of triangle) seen.add(place(vertex));
    const indices = triangles.filter((triangle) => triangle.some((vertex) => seen.has(place(vertex)))).flat();
    const position = [...part.position];
    for (const vertex of new Set(indices)) {
      const depth = Math.min(coversOf(vertex, LOOSE), MAX_LAYERS) * SINK;
      for (let k = 0; k < 3; k++) position[vertex * 3 + k] -= part.normal[vertex * 3 + k] * depth;
    }
    return { ...part, position, indices };
  }).filter(({ indices }) => indices.length);
}

// dropped: 使わないメッシュ / switched: 表示を切り替えるメッシュ / keep・bake: 残すモーフと焼き込むモーフ
// dryRun: 作り直さずに、性能の見込みだけを返す
export async function optimizeForQuest(bytes, { dropped, switched, keep, bake, images: codec = canvasImages, dryRun = false }) {
  const vrm = await openVrm(bytes);
  const { model } = vrm;
  const anchors = anchorsOf(model);
  const { parts: read, inverse, bindings } = readParts(model, vrm.readView, { skip: dropped, keep, bake });
  // 判定を行うコライダーは付けない
  const { moved, links, holders, physBones, physBoneColliders, counts } = planSprings(model, weightedBones(read),
    { ...QUEST_LIMITS, physBoneColliders: 0 });
  const source = moveWeights(read, moved);
  const properties = model.extensions.VRM.materialProperties;
  const materials = new Set(source.map((part) => part.material));
  const transparent = new Set([...materials].filter((material) => properties[material].floatProperties._BlendMode >= 2));
  const { tints, opened, openedBy } = readTints(model, materials, bindings);
  const shown = source.filter((part) => !opened.has(part.material) || openedBy(part));
  const stats = {
    triangles: Math.min(countTriangles(shown), QUEST_LIMITS.triangles), skinnedMeshes: 1, materials: transparent.size ? 2 : 1,
    bones: weightedBones(shown).size, ...counts, textureMegabytes: ATLAS_SIZE ** 2 * 4 / 3 / 2 ** 20
  };
  if (dryRun) return { stats };

  const images = new Map();
  for (const material of materials) images.set(material, await codec.decode(vrm.imageOf(material)));
  const cut = shown.map((part) => {
    const { _BlendMode, _Cutoff = 0.5 } = properties[part.material].floatProperties;
    return _BlendMode === 1 ? cutTransparent(part, images.get(part.material), _Cutoff) : part;
  });
  const parts = simplify(removeCovered(cut, transparent, switched), QUEST_LIMITS.triangles);
  const texture = await addAtlas(vrm, buildAtlas(parts, images, tints, transparent, ATLAS_SIZE), 'Quest Atlas', codec);
  for (const part of parts) if (opened.has(part.material)) foldHidden(part, openedBy(part));
  for (const part of parts) {
    addGazeShapes(model, part, anchors);
    if (switched.has(part.name)) addHideShape(part, anchors);
  }
  const primitives = [false, true].flatMap((blend) => {
    const members = parts.filter((part) => transparent.has(part.material) === blend);
    return members.length ? [{ parts: members,
      material: addMaterial(vrm, { name: blend ? 'Quest Transparent' : 'Quest Opaque', parts: members, blend, texture }) }] : [];
  });
  replaceMeshes(vrm, [{ name: 'Body', primitives }], { inverse, bindings, moved, links, holders });
  return { vrm: vrm.pack(), physBones, physBoneColliders, stats: { ...stats, triangles: countTriangles(parts) } };
}
