// Quest版のモデルを、VRChatのモバイル向けパフォーマンスランク「Medium」に収まる形へ作り直す。
// 見た目を焼き込んだ VRM 0.x（vrm-export.js の出力）を受け取り、次の処理を行う。
//   - 揺れる骨を束ね、不要になった骨の重みを残る骨へ移す
//   - 切り抜き（cutout）を実際の形に切り、面を減らし、1つのメッシュにまとめる
//   - テクスチャを1枚に並べ直し、材質を不透明・半透明の2つにする
// 上限の値は VRChat SDK 3.10.7 の Medium_Quest.asset による。
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { compactVrm } from '../avatar-customize/vrm-compact.js';
import { packVrm, readVrm } from '../avatar-customize/vrm-export.js';

export const QUEST_LIMITS = Object.freeze({
  triangles: 15000, skinnedMeshes: 2, materials: 2, bones: 150, physBones: 6, physBoneTransforms: 32
});
const ATLAS_SIZE = 2048;
const BLEED = 16; // 絵の縁の色を、何画素外まで広げるか
const GUTTER = 6; // 縮小表示で隣の絵がにじまないための余白（画素）
const MIN_AREA = 192; // 絵を移すときの最小の幅と高さ（元の絵の画素）
const FACE_DETAIL = 3; // 顔の絵を使う面は、ほかより細かく残す
const FACE_TEXTURE_SCALE = 1.6;

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const READERS = {
  5121: ['getUint8', 1, 255], 5123: ['getUint16', 2, 65535], 5125: ['getUint32', 4, 1], 5126: ['getFloat32', 4, 1]
};

function readAccessor(model, readView, index) {
  const accessor = model.accessors[index];
  const size = COMPONENTS[accessor.type];
  const output = new Float32Array(accessor.count * size);
  const dataView = (id) => {
    const bytes = readView(id);
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  };
  const reader = (type) => {
    if (!READERS[type]) throw new Error(`Unsupported VRM accessor component type ${type}`);
    return READERS[type];
  };
  const [method, bytes, max] = reader(accessor.componentType);
  const divide = accessor.normalized ? max : 1;
  if (accessor.bufferView !== undefined) {
    const view = dataView(accessor.bufferView);
    const stride = model.bufferViews[accessor.bufferView].byteStride || size * bytes;
    for (let i = 0; i < accessor.count; i++)
      for (let k = 0; k < size; k++)
        output[i * size + k] = view[method]((accessor.byteOffset ?? 0) + i * stride + k * bytes, true) / divide;
  }
  if (accessor.sparse) {
    const { count, indices, values } = accessor.sparse;
    const [indexMethod, indexBytes] = reader(indices.componentType);
    const indexView = dataView(indices.bufferView);
    const valueView = dataView(values.bufferView);
    for (let i = 0; i < count; i++) {
      const vertex = indexView[indexMethod]((indices.byteOffset ?? 0) + i * indexBytes, true);
      for (let k = 0; k < size; k++)
        output[vertex * size + k] = valueView[method]((values.byteOffset ?? 0) + (i * size + k) * bytes, true) / divide;
    }
  }
  return output;
}

// 揺れる骨は、束ごとに根元の1本だけを残す。上限を超える分は、短い束から順に揺れをやめる。
// 戻り値: moved（なくす骨 → 重みの移し先）と、残す骨の PhysBone の設定
export function questSprings(model) {
  const secondary = model.extensions?.VRM?.secondaryAnimation;
  const { nodes } = model;
  const moved = new Map();
  if (!secondary?.boneGroups?.length) return { moved, physBones: [] };
  const parentOf = new Map();
  nodes.forEach((node, i) => { for (const child of node.children ?? []) parentOf.set(child, i); });
  const strands = secondary.boneGroups.flatMap((group, order) => (group.bones ?? []).map((root) => {
    const tip = [0, 0, 0];
    let length = 0;
    for (let bone = nodes[root].children?.[0]; bone !== undefined; bone = nodes[bone].children?.[0]) {
      const step = nodes[bone].translation ?? [0, 0, 0];
      step.forEach((value, axis) => { tip[axis] += value; });
      length += Math.hypot(...step);
    }
    if (!length) {
      // 子のない骨には、VRM 0.x と同じ 7 cm の仮の先端を付ける
      const step = nodes[root].translation ?? [0, 1, 0];
      const distance = Math.hypot(...step) || 1;
      step.forEach((value, axis) => { tip[axis] = value / distance * 0.07; });
      length = 0.07;
    }
    return { order, root, parent: parentOf.get(root), tip, length };
  }));
  if (strands.some(({ parent }) => parent === undefined)) throw new Error('Spring bone root has no parent');
  // PhysBone は束の親に1つ付けるため、親も影響を受ける骨に数える
  const componentOf = ({ order, parent }) => `${order}:${parent}`;
  const kept = [];
  const components = new Set();
  for (const strand of [...strands].sort((a, b) => b.length - a.length)) {
    const key = componentOf(strand);
    const next = components.size + Number(!components.has(key));
    if (next > QUEST_LIMITS.physBones || kept.length + 1 + next > QUEST_LIMITS.physBoneTransforms) continue;
    components.add(key);
    kept.push(strand);
  }
  const move = (bone, target) => {
    for (const child of nodes[bone].children ?? []) {
      moved.set(child, target);
      move(child, target);
    }
  };
  for (const strand of strands) {
    const target = kept.includes(strand) ? strand.root : strand.parent;
    if (target !== strand.root) moved.set(strand.root, target);
    move(strand.root, target);
  }
  const physBones = [...components].map((key) => {
    const members = kept.filter((strand) => componentOf(strand) === key);
    const [{ order, parent }] = members;
    const group = secondary.boneGroups[order];
    const roots = new Set(members.map(({ root }) => root));
    const stiffiness = Math.max(0, group.stiffiness ?? 1);
    const drag = Math.min(1, Math.max(0, group.dragForce ?? 0.4));
    const { x = 0, y = -1, z = 0 } = group.gravityDir ?? {};
    return {
      root: nodes[parent].name,
      ignore: nodes[parent].children.filter((child) => !roots.has(child) && !moved.has(child)).map((child) => nodes[child].name),
      pull: stiffiness / (stiffiness + 6),
      momentum: (1 - drag) * 0.9,
      stiffness: drag * 0.5,
      gravity: Math.min(1, Math.max(0, group.gravityPower ?? 0)) * (-y / (Math.hypot(x, y, z) || 1)),
      gravityFalloff: 0.5,
      radius: group.hitRadius ?? 0,
      colliders: [],
      endpoint: [0, 1, 2].map((axis) => members.reduce((sum, { tip }) => sum + tip[axis], 0) / members.length)
    };
  });
  return { moved, physBones };
}

// 頂点の列を持つ部品。targets は表情などのモーフ（名前 → 位置の差）
const emptyPart = (source) => ({ ...source, position: [], normal: [], uv: [], joints: [], weights: [],
  targets: new Map([...source.targets.keys()].map((name) => [name, []])), indices: [] });

function readParts(model, readView, moved) {
  const joints = new Map(); // 骨の番号 → まとめた骨の一覧での番号
  const inverse = [];
  const bindings = new Map(); // `${mesh}:${index}` → まとめたモーフの名前
  const signatures = new Map();
  const groups = model.extensions.VRM.blendShapeMaster?.blendShapeGroups ?? [];
  const usedBy = (mesh, index) => JSON.stringify(groups.flatMap(({ binds = [] }, group) =>
    binds.filter((bind) => bind.mesh === mesh && bind.index === index).map(({ weight }) => [group, weight])));
  const parts = [];
  for (const node of model.nodes) {
    if (node.mesh === undefined) continue;
    if (node.skin === undefined) throw new Error(`Quest export needs a skinned mesh: ${node.name}`);
    const mesh = model.meshes[node.mesh];
    const skin = model.skins[node.skin];
    const matrices = readAccessor(model, readView, skin.inverseBindMatrices);
    const jointOf = skin.joints.map((bone) => moved.get(bone) ?? bone);
    for (const [i, bone] of skin.joints.entries()) {
      if (joints.has(bone) || moved.has(bone)) continue;
      joints.set(bone, joints.size);
      inverse.push(...matrices.subarray(i * 16, i * 16 + 16));
    }
    for (const primitive of mesh.primitives) {
      if (primitive.indices === undefined || (primitive.mode ?? 4) !== 4 || primitive.extensions)
        throw new Error(`Quest export does not support the geometry of ${node.name}`);
      const read = (name) => readAccessor(model, readView, primitive.attributes[name]);
      const position = read('POSITION');
      const targets = new Map();
      for (const [index, { POSITION }] of (primitive.targets ?? []).entries()) {
        if (POSITION === undefined) continue;
        const delta = readAccessor(model, readView, POSITION);
        const signature = usedBy(node.mesh, index);
        if (signature === '[]') {
          const weight = node.weights?.[index] ?? mesh.weights?.[index] ?? 0;
          if (weight) for (let i = 0; i < position.length; i++) position[i] += delta[i] * weight;
          continue;
        }
        // 同じ名前でも使われ方が異なるモーフは、別のものとして残す
        let name = mesh.extras?.targetNames?.[index] ?? primitive.extras?.targetNames?.[index] ?? `morph ${index}`;
        while (signatures.has(name) && signatures.get(name) !== signature) name += ` ${node.name}`;
        signatures.set(name, signature);
        bindings.set(`${node.mesh}:${index}`, name);
        targets.set(name, delta);
      }
      parts.push({
        name: node.name, mesh: node.mesh, material: primitive.material, targets, position,
        normal: read('NORMAL'), uv: read('TEXCOORD_0'), weights: read('WEIGHTS_0'),
        joints: read('JOINTS_0').map((joint) => joints.get(jointOf[joint])),
        indices: readAccessor(model, readView, primitive.indices)
      });
    }
  }
  return { parts, joints, inverse, bindings, morphs: [...signatures.keys()] };
}

function copyVertex(from, to, a, b = a, t = 0) {
  const mix = (source, size, k) => source[a * size + k] + (source[b * size + k] - source[a * size + k]) * t;
  const vertex = to.position.length / 3;
  for (let k = 0; k < 3; k++) to.position.push(mix(from.position, 3, k));
  const normal = [0, 1, 2].map((k) => mix(from.normal, 3, k));
  const length = Math.hypot(...normal) || 1;
  to.normal.push(...normal.map((value) => value / length));
  for (let k = 0; k < 2; k++) to.uv.push(mix(from.uv, 2, k));
  const weights = new Map();
  for (const [source, share] of t ? [[a, 1 - t], [b, t]] : [[a, 1]])
    for (let k = 0; k < 4; k++) {
      const weight = from.weights[source * 4 + k] * share;
      const joint = from.joints[source * 4 + k];
      if (weight > 0) weights.set(joint, (weights.get(joint) ?? 0) + weight);
    }
  const strongest = [...weights].sort((x, y) => y[1] - x[1]).slice(0, 4);
  const total = strongest.reduce((sum, [, weight]) => sum + weight, 0) || 1;
  for (let k = 0; k < 4; k++) {
    to.joints.push(strongest[k]?.[0] ?? 0);
    to.weights.push((strongest[k]?.[1] ?? 0) / total);
  }
  for (const [name, delta] of from.targets) for (let k = 0; k < 3; k++) to.targets.get(name).push(mix(delta, 3, k));
  return vertex;
}

const wrap = (value, size) => ((value % size) + size) % size;

// Quest の材質は切り抜きに対応しない。絵の透明な部分を、面の側で切り落とす
function cutTransparent(part, image, cutoff) {
  const level = (u, v) => {
    const x = u * image.width - 0.5;
    const y = v * image.height - 0.5;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const at = (px, py) => image.data[(wrap(py, image.height) * image.width + wrap(px, image.width)) * 4 + 3];
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * (x - x0);
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * (x - x0);
    return top + (bottom - top) * (y - y0) - cutoff * 255;
  };
  const output = emptyPart(part);
  const copied = new Map();
  const corner = (vertex) => {
    if (!copied.has(vertex)) copied.set(vertex, copyVertex(part, output, vertex));
    return copied.get(vertex);
  };
  const crossing = (first, second) => {
    // 隣の面と同じ点になるよう、辺の向きを揃えて求める
    const [a, b] = first < second ? [first, second] : [second, first];
    const key = `${a}:${b}`;
    if (copied.has(key)) return copied.get(key);
    const levelAt = (t) => level(part.uv[a * 2] + (part.uv[b * 2] - part.uv[a * 2]) * t,
      part.uv[a * 2 + 1] + (part.uv[b * 2 + 1] - part.uv[a * 2 + 1]) * t);
    const inside = levelAt(0) >= 0;
    let low = 0;
    let high = 1;
    for (let i = 0; i < 12; i++) {
      const middle = (low + high) / 2;
      if ((levelAt(middle) >= 0) === inside) low = middle;
      else high = middle;
    }
    copied.set(key, copyVertex(part, output, a, b, (low + high) / 2));
    return copied.get(key);
  };
  const visible = (vertex) => level(part.uv[vertex * 2], part.uv[vertex * 2 + 1]) >= 0;
  for (let i = 0; i < part.indices.length; i += 3) {
    const triangle = [part.indices[i], part.indices[i + 1], part.indices[i + 2]];
    const polygon = [];
    for (let k = 0; k < 3; k++) {
      const a = triangle[k];
      const b = triangle[(k + 1) % 3];
      if (visible(a)) polygon.push(corner(a));
      if (visible(a) !== visible(b)) polygon.push(crossing(a, b));
    }
    for (let k = 2; k < polygon.length; k++) output.indices.push(polygon[0], polygon[k - 1], polygon[k]);
  }
  return output;
}

// 服などのすぐ下にあり、外から見えない面を除く。面を減らしたときに下の肌が突き抜けることも防ぐ。
// 揺れる髪のように別々に動くものの下は残すため、同じ骨に付く面だけを覆いとみなす
function removeCovered(parts, transparent) {
  const REACH = 0.015;
  const LOOSE = 0.03; // ゆとりのある服の下は、除かずに重なりの枚数だけ内側へ寄せる
  const SINK = 0.004;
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
      if (!covered.has(vertex)) covered.set(vertex, coversOf(vertex, REACH) > 0);
      return covered.get(vertex);
    };
    const coversOf = (vertex, reach) => {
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
              if (entry.part !== part && !covers.has(entry.part) && joints.some((joint) => entry.joints.has(joint)) &&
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
      const depth = coversOf(vertex, LOOSE) * SINK;
      for (let k = 0; k < 3; k++) position[vertex * 3 + k] -= part.normal[vertex * 3 + k] * depth;
    }
    return { ...part, position, indices };
  }).filter(({ indices }) => indices.length);
}

// 形・法線・絵・表情のずれを長さ（m）に換算し、どの部品も同じずれまで面を減らす
function simplify(parts, limit) {
  const faces = new Set(parts.filter(({ targets }) => targets.size).map(({ material }) => material));
  const inputs = parts.map((part) => {
    const count = part.position.length / 3;
    let position = Float32Array.from(part.position);
    // よく動く表情を選び、開いた口や閉じた目の形も保つ（渡せる値は1頂点32個まで）
    const movement = (delta) => delta.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
    const shapes = [...part.targets.values()].map((delta) => ({ delta, most: movement(delta) }))
      .sort((a, b) => b.most - a.most).slice(0, 9).filter(({ most }) => most > 1e-5).map(({ delta }) => delta);
    // 普段は畳まれている絵（汗など）は、開いた形で面を減らす
    const mouth = part.targets.get('a');
    const lock = new Uint8Array(count);
    if (mouth) {
      // 閉じた口の中は面積がなく、形のずれが測れない。大きく動く口の周りは減らさない
      const most = movement(mouth);
      for (let i = 0; i < count; i++) if (Math.hypot(...[0, 1, 2].map((k) => mouth[i * 3 + k])) > most * 0.2) lock[i] = 1;
    }
    if (shapes.length) {
      const open = position.map((value, k) => value + shapes[0][k]);
      if (MeshoptSimplifier.getScale(position, 3) < MeshoptSimplifier.getScale(open, 3) * 0.5) position = open;
    }
    const scale = MeshoptSimplifier.getScale(position, 3) || 1;
    const morphs = shapes.length;
    const size = 5 + morphs * 3;
    const attributes = new Float32Array(count * size);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) attributes[i * size + k] = part.normal[i * 3 + k];
      for (let k = 0; k < 2; k++) attributes[i * size + 3 + k] = part.uv[i * 2 + k];
      for (let m = 0; m < morphs; m++)
        for (let k = 0; k < 3; k++) attributes[i * size + 5 + m * 3 + k] = shapes[m][i * 3 + k];
    }
    const weights = [0.003, 0.003, 0.003, 1, 1, ...Array(morphs * 3).fill(3)].map((weight) => weight / scale);
    const detail = faces.has(part.material) ? FACE_DETAIL : 1;
    return { position, attributes, size, weights, detail, lock, indices: Uint32Array.from(part.indices) };
  });
  const reduce = (error) => inputs.map(({ position, attributes, size, weights, detail, lock, indices }) =>
    MeshoptSimplifier.simplifyWithAttributes(indices, position, 3, attributes, size, weights, lock, 0, error / detail,
      ['ErrorAbsolute', 'Prune'])[0]);
  const total = (lists) => lists.reduce((sum, { length }) => sum + length / 3, 0);
  let best = inputs.map(({ indices }) => indices);
  if (total(best) > limit) {
    let low = 0;
    let high = 0.1;
    best = null;
    for (let i = 0; i < 14; i++) {
      const middle = (low + high) / 2;
      const result = reduce(middle);
      if (total(result) <= limit) {
        best = result;
        high = middle;
      } else low = middle;
    }
    if (!best) throw new Error(`Could not reduce the Quest avatar to ${limit} triangles`);
  }
  return parts.map((part, i) => {
    const output = emptyPart(part);
    const copied = new Map();
    for (const vertex of best[i]) {
      if (!copied.has(vertex)) copied.set(vertex, copyVertex(part, output, vertex));
      output.indices.push(copied.get(vertex));
    }
    return output;
  }).filter(({ indices }) => indices.length);
}

// 材質の色を変えて現れる絵（頬の赤みなど）は、材質をまとめると色を変えられない。
// 普段は顔の内側の1点に畳み、同じ表情のモーフで元の形に開く
function foldHidden(part, name) {
  const count = part.position.length / 3;
  const mean = (values) => [0, 1, 2].map((k) => {
    let sum = 0;
    for (let i = 0; i < count; i++) sum += values[i * 3 + k];
    return sum / count;
  });
  const normal = mean(part.normal);
  const length = Math.hypot(...normal) || 1;
  const point = mean(part.position).map((value, k) => value - normal[k] / length * 0.04);
  const open = part.targets.get(name);
  for (let i = 0; i < count * 3; i++) {
    open[i] += part.position[i] - point[i % 3];
    part.position[i] = point[i % 3];
  }
}

// 空いている長方形の一覧から、余りが最も小さい場所へ順に置く
function packRects(rects, size) {
  let free = [{ x: 0, y: 0, w: size, h: size }];
  const placed = new Map();
  for (const rect of [...rects].sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h))) {
    let spot = null;
    let score = Infinity;
    for (const area of free) {
      if (area.w < rect.w || area.h < rect.h) continue;
      const rest = Math.min(area.w - rect.w, area.h - rect.h);
      if (rest < score) { score = rest; spot = { x: area.x, y: area.y, w: rect.w, h: rect.h }; }
    }
    if (!spot) return null;
    placed.set(rect.key, spot);
    free = free.flatMap((area) => {
      if (spot.x >= area.x + area.w || spot.x + spot.w <= area.x || spot.y >= area.y + area.h || spot.y + spot.h <= area.y)
        return [area];
      return [
        { ...area, w: spot.x - area.x },
        { ...area, x: spot.x + spot.w, w: area.x + area.w - spot.x - spot.w },
        { ...area, h: spot.y - area.y },
        { ...area, y: spot.y + spot.h, h: area.y + area.h - spot.y - spot.h }
      ].filter(({ w, h }) => w > 0 && h > 0);
    });
    free = free.filter((a, i) => !free.some((b, j) => i !== j && a.x >= b.x && a.y >= b.y &&
      a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && (i > j || a.w !== b.w || a.h !== b.h || a.x !== b.x || a.y !== b.y)));
  }
  return placed;
}

// 絵のない画素を隣の色で埋める。縮小表示で、切り抜きの縁に背景の色がにじむことを防ぐ
function bleedColors(data, filled, size) {
  let edge = [];
  for (let i = 0; i < filled.length; i++) if (filled[i]) edge.push(i);
  for (let step = 0; step < BLEED && edge.length; step++) {
    const next = [];
    for (const from of edge) {
      const x = from % size;
      for (const to of [x > 0 ? from - 1 : -1, x < size - 1 ? from + 1 : -1, from - size, from + size]) {
        if (to < 0 || to >= filled.length || filled[to]) continue;
        filled[to] = 1;
        for (let c = 0; c < 3; c++) data[to * 4 + c] = data[from * 4 + c];
        next.push(to);
      }
    }
    edge = next;
  }
}

// 使っている範囲だけを1枚に並べ、部品の UV を書き換える
function buildAtlas(parts, images, tints, transparent) {
  let areas = parts.map((part) => {
    const bounds = [Infinity, Infinity, -Infinity, -Infinity];
    const { width, height } = images.get(part.material);
    for (let i = 0; i < part.uv.length; i += 2) {
      bounds[0] = Math.min(bounds[0], part.uv[i] * width);
      bounds[1] = Math.min(bounds[1], part.uv[i + 1] * height);
      bounds[2] = Math.max(bounds[2], part.uv[i] * width);
      bounds[3] = Math.max(bounds[3], part.uv[i + 1] * height);
    }
    // 色の帯の1行だけを使う服がある。縮小表示で隣の絵が混ざらないよう、細い範囲は元の絵の周囲ごと移す
    const widen = (from, to) => {
      const extra = Math.max(0, MIN_AREA - (to - from)) / 2;
      return [Math.floor(from - extra), Math.ceil(to + extra) + 1];
    };
    const [x0, x1] = widen(bounds[0], bounds[2]);
    const [y0, y1] = widen(bounds[1], bounds[3]);
    return { material: part.material, parts: [part], face: part.targets.size > 0, bounds: [x0, y0, x1, y1] };
  });
  // 同じ絵の重なる範囲は、別々に置くより狭くなる場合だけまとめる
  const area = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0);
  const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < areas.length && !merged; i++)
      for (let j = i + 1; j < areas.length && !merged; j++) {
        const [a, b] = [areas[i], areas[j]];
        const bounds = union(a.bounds, b.bounds);
        if (a.material !== b.material || area(bounds) > area(a.bounds) + area(b.bounds)) continue;
        areas = areas.filter((item) => item !== a && item !== b);
        areas.push({ material: a.material, parts: [...a.parts, ...b.parts], face: a.face || b.face, bounds });
        merged = true;
      }
  }
  let placed = null;
  let scale = 1.02;
  const scaleOf = (item) => Math.min(1, scale * (item.face ? FACE_TEXTURE_SCALE : 1));
  while (!placed) {
    scale *= 0.98;
    if (scale < 0.05) throw new Error('Could not fit the Quest avatar textures');
    placed = packRects(areas.map((item, key) => ({ key,
      w: Math.ceil((item.bounds[2] - item.bounds[0]) * scaleOf(item)) + GUTTER * 2,
      h: Math.ceil((item.bounds[3] - item.bounds[1]) * scaleOf(item)) + GUTTER * 2 })), ATLAS_SIZE);
  }
  const data = new Uint8ClampedArray(ATLAS_SIZE * ATLAS_SIZE * 4);
  const filled = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE);
  for (const [key, spot] of placed) {
    const { material, bounds, parts: members, face } = areas[key];
    const ratio = scaleOf({ face });
    const image = images.get(material);
    const tint = tints.get(material);
    const blended = transparent.has(material);
    for (let y = 0; y < spot.h; y++)
      for (let x = 0; x < spot.w; x++) {
        // 元の画素の中央同士を対応させ、4点を混ぜる。透明な画素の色は混ぜない
        const sx = bounds[0] + (x - GUTTER + 0.5) / ratio - 0.5;
        const sy = bounds[1] + (y - GUTTER + 0.5) / ratio - 0.5;
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const sum = [0, 0, 0];
        const plain = [0, 0, 0];
        let alpha = 0;
        for (let k = 0; k < 4; k++) {
          const share = (k & 1 ? sx - x0 : 1 - sx + x0) * (k & 2 ? sy - y0 : 1 - sy + y0);
          const from = (wrap(y0 + (k >> 1), image.height) * image.width + wrap(x0 + (k & 1), image.width)) * 4;
          const opacity = image.data[from + 3] / 255 * share;
          alpha += opacity;
          for (let c = 0; c < 3; c++) {
            sum[c] += image.data[from + c] * opacity;
            plain[c] += image.data[from + c] * share;
          }
        }
        const to = ((spot.y + y) * ATLAS_SIZE + spot.x + x) * 4;
        if (alpha > 0.1) filled[to / 4] = 1;
        for (let c = 0; c < 3; c++) data[to + c] = (alpha > 0.001 ? sum[c] / alpha : plain[c]) * tint[c];
        data[to + 3] = blended ? alpha * 255 * tint[3] : 255;
      }
    for (const part of members) {
      const { width, height } = image;
      for (let i = 0; i < part.uv.length; i += 2) {
        part.uv[i] = (spot.x + GUTTER + (part.uv[i] * width - bounds[0]) * ratio) / ATLAS_SIZE;
        part.uv[i + 1] = (spot.y + GUTTER + (part.uv[i + 1] * height - bounds[1]) * ratio) / ATLAS_SIZE;
      }
    }
  }
  bleedColors(data, filled, ATLAS_SIZE);
  return { data, width: ATLAS_SIZE, height: ATLAS_SIZE };
}

function joinParts(parts, morphs) {
  const joined = { ...emptyPart({ targets: new Map(morphs.map((name) => [name, null])) }) };
  for (const part of parts) {
    const offset = joined.position.length / 3;
    const count = part.position.length;
    for (const key of ['position', 'normal', 'uv', 'joints', 'weights']) for (const value of part[key]) joined[key].push(value);
    for (const index of part.indices) joined.indices.push(offset + index);
    for (const [name, delta] of joined.targets) {
      const source = part.targets.get(name);
      for (let i = 0; i < count; i++) delta.push(source?.[i] ?? 0);
    }
  }
  return joined;
}

// 使わなくなった節を取り除き、番号の参照を付け直す
function removeNodes(model, removed) {
  const next = new Map();
  model.nodes = model.nodes.filter((_, index) => {
    if (removed.has(index)) return false;
    next.set(index, next.size);
    return true;
  });
  const list = (indices) => indices.filter((index) => next.has(index)).map((index) => next.get(index));
  for (const node of model.nodes) {
    if (!node.children) continue;
    node.children = list(node.children);
    if (!node.children.length) delete node.children;
  }
  for (const scene of model.scenes) scene.nodes = list(scene.nodes);
  const vrm = model.extensions.VRM;
  for (const bone of vrm.humanoid.humanBones) bone.node = next.get(bone.node);
  if (vrm.firstPerson?.firstPersonBone >= 0) vrm.firstPerson.firstPersonBone = next.get(vrm.firstPerson.firstPersonBone);
  return next;
}

// ブラウザーで画像と画素を変換する（テストでは差し替える）
export const canvasImages = {
  async decode(blob) {
    const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return context.getImageData(0, 0, canvas.width, canvas.height);
  },
  async encode({ data, width, height }) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
    return new Promise((resolve, reject) => canvas.toBlob(
      (png) => png ? resolve(png) : reject(new Error('Could not encode the Quest texture')), 'image/png'));
  }
};

export async function optimizeForQuest(bytes, { images: codec = canvasImages } = {}) {
  await MeshoptSimplifier.ready;
  const { model, binary } = readVrm(bytes);
  const vrm = model.extensions.VRM;
  if (!vrm?.materialProperties) throw new Error('Quest export needs a VRM 0.x avatar');
  const views = model.bufferViews.map(({ byteOffset = 0, byteLength }) => binary.subarray(byteOffset, byteOffset + byteLength));
  const readView = (index) => views[index];
  const { moved, physBones } = questSprings(model);
  const { parts: source, joints, inverse, bindings, morphs } = readParts(model, readView, moved);

  const images = new Map();
  const tints = new Map();
  const transparent = new Set();
  const opened = new Map(); // 普段は見えない材質 → 見えるようにする表情の番号
  const groups = vrm.blendShapeMaster?.blendShapeGroups ?? [];
  for (const material of new Set(source.map((part) => part.material))) {
    const properties = vrm.materialProperties[material];
    const image = model.images[model.textures[properties.textureProperties._MainTex].source];
    images.set(material, await codec.decode(new Blob([views[image.bufferView]], { type: image.mimeType })));
    if (properties.floatProperties._BlendMode >= 2) transparent.add(material);
    let tint = properties.vectorProperties._Color ?? [1, 1, 1, 1];
    if (tint[3] === 0) {
      const group = groups.findIndex(({ materialValues }) => materialValues?.some(({ materialName, propertyName }) =>
        materialName === properties.name && propertyName === '_Color'));
      opened.set(material, group);
      tint = groups[group]?.materialValues.find(({ materialName }) => materialName === properties.name).targetValue ?? tint;
    }
    tints.set(material, tint);
  }
  const openedBy = (part) => {
    const bind = groups[opened.get(part.material)]?.binds?.find(({ mesh }) => mesh === part.mesh);
    return bind && bindings.get(`${part.mesh}:${bind.index}`);
  };
  const cut = source
    .filter((part) => !opened.has(part.material) || openedBy(part))
    .map((part) => {
      const { _BlendMode, _Cutoff = 0.5 } = vrm.materialProperties[part.material].floatProperties;
      return _BlendMode === 1 ? cutTransparent(part, images.get(part.material), _Cutoff) : part;
    });
  const parts = simplify(removeCovered(cut, transparent), QUEST_LIMITS.triangles);
  const atlas = buildAtlas(parts, images, tints, transparent);
  for (const part of parts) if (opened.has(part.material)) foldHidden(part, openedBy(part));

  const chunks = [];
  let length = binary.byteLength;
  const append = (data, target) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    model.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, ...(target && { target }) });
    views.push(bytes);
    chunks.push(bytes);
    length += bytes.byteLength;
    return views.length - 1;
  };
  const accessor = (entry) => model.accessors.push(entry) - 1;

  // 重みを持つ骨だけを残す
  const used = new Set();
  for (const part of parts) part.weights.forEach((weight, i) => { if (weight > 0) used.add(part.joints[i]); });
  const bones = [...joints].filter(([, joint]) => used.has(joint));
  const jointIndex = new Map(bones.map(([, joint], index) => [joint, index]));
  if (bones.length > QUEST_LIMITS.bones) throw new Error(`Quest avatar uses ${bones.length} bones`);

  const png = await codec.encode(atlas);
  const image = model.images.push({ name: 'Quest Atlas', mimeType: 'image/png',
    bufferView: append(new Uint8Array(await png.arrayBuffer())) }) - 1;
  const sampler = (model.samplers ??= []).push({ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }) - 1;
  const texture = model.textures.push({ sampler, source: image }) - 1;
  const material = (name, members, blend) => {
    const base = structuredClone(vrm.materialProperties[members[0].material]);
    const doubleSided = members.some((part) => vrm.materialProperties[part.material].floatProperties._CullMode === 0);
    Object.assign(base, { name, renderQueue: blend ? 3000 : 2000, textureProperties: { _MainTex: texture, _ShadeTexture: texture } });
    Object.assign(base.floatProperties, { _BlendMode: blend ? 2 : 0, _CullMode: doubleSided ? 0 : 2, _OutlineWidthMode: 0, _OutlineWidth: 0 });
    base.vectorProperties = { _Color: [1, 1, 1, 1], _ShadeColor: [1, 1, 1, 1] };
    base.keywordMap = blend ? { _ALPHABLEND_ON: true } : {};
    base.tagMap = { RenderType: blend ? 'Transparent' : 'Opaque' };
    vrm.materialProperties.push(base);
    model.materials.push({ name, doubleSided, alphaMode: blend ? 'BLEND' : 'OPAQUE',
      pbrMetallicRoughness: { baseColorTexture: { index: texture }, metallicFactor: 0, roughnessFactor: 0.9 },
      extensions: { KHR_materials_unlit: {} } });
    return model.materials.length - 1;
  };
  const primitive = (members, blend) => {
    const part = joinParts(members, morphs);
    const count = part.position.length / 3;
    const bounds = [0, 1, 2].map((axis) => {
      let [min, max] = [Infinity, -Infinity];
      for (let i = axis; i < part.position.length; i += 3) {
        min = Math.min(min, Math.fround(part.position[i]));
        max = Math.max(max, Math.fround(part.position[i]));
      }
      return [min, max];
    });
    const floats = (values, type, extra) => accessor({ componentType: 5126, count, type,
      bufferView: append(Float32Array.from(values), 34962), ...extra });
    return {
      mode: 4,
      material: material(blend ? 'Quest Transparent' : 'Quest Opaque', members, blend),
      indices: accessor({ componentType: 5125, count: part.indices.length, type: 'SCALAR',
        bufferView: append(Uint32Array.from(part.indices), 34963) }),
      attributes: {
        POSITION: floats(part.position, 'VEC3', { min: bounds.map(([min]) => min), max: bounds.map(([, max]) => max) }),
        NORMAL: floats(part.normal, 'VEC3'),
        TEXCOORD_0: floats(part.uv, 'VEC2'),
        WEIGHTS_0: floats(part.weights, 'VEC4'),
        JOINTS_0: accessor({ componentType: 5123, count, type: 'VEC4',
          bufferView: append(Uint16Array.from(part.joints, (joint) => jointIndex.get(joint) ?? 0), 34962) })
      },
      // 動く頂点だけを記録する。何も動かないモーフにも、形式上1点を置く
      ...(morphs.length && { targets: morphs.map((name) => {
        const delta = part.targets.get(name);
        const vertices = [];
        for (let i = 0; i < count; i++) if (Math.hypot(delta[i * 3], delta[i * 3 + 1], delta[i * 3 + 2]) > 1e-6) vertices.push(i);
        if (!vertices.length) vertices.push(0);
        const values = Float32Array.from(vertices.flatMap((i) => [delta[i * 3], delta[i * 3 + 1], delta[i * 3 + 2]]));
        const range = [0, 1, 2].map((axis) => values.reduce(([min, max], value, i) =>
          i % 3 === axis ? [Math.min(min, value), Math.max(max, value)] : [min, max], [0, 0]));
        return { POSITION: accessor({ componentType: 5126, count, type: 'VEC3',
          min: range.map(([min]) => min), max: range.map(([, max]) => max),
          sparse: { count: vertices.length,
            indices: { componentType: 5125, bufferView: append(Uint32Array.from(vertices)) },
            values: { bufferView: append(values) } } }) };
      }) })
    };
  };
  const opaque = parts.filter((part) => !transparent.has(part.material));
  const blended = parts.filter((part) => transparent.has(part.material));
  const primitives = [];
  if (opaque.length) primitives.push(primitive(opaque, false));
  if (blended.length) primitives.push(primitive(blended, true));
  const mesh = model.meshes.push({ name: 'Body', primitives, extras: { targetNames: morphs } }) - 1;

  const removed = new Set(moved.keys());
  model.nodes.forEach((node, index) => {
    if (node.mesh === undefined) return;
    delete node.mesh;
    delete node.skin;
    delete node.weights;
    if (!node.children?.length && !joints.has(index)) removed.add(index);
  });
  const body = model.nodes.push({ name: 'Body', mesh, skin: 0 }) - 1;
  model.scenes[model.scene ?? 0].nodes.push(body);
  const matrices = new Float32Array(bones.flatMap(([, joint]) => inverse.slice(joint * 16, joint * 16 + 16)));
  const next = removeNodes(model, removed);
  model.skins = [{ joints: bones.map(([bone]) => next.get(bone)),
    inverseBindMatrices: accessor({ componentType: 5126, count: bones.length, type: 'MAT4', bufferView: append(matrices) }) }];

  for (const group of groups) {
    const binds = new Map();
    for (const { mesh: from, index, weight } of group.binds ?? []) {
      const name = bindings.get(`${from}:${index}`);
      if (name) binds.set(name, { mesh, index: morphs.indexOf(name), weight });
    }
    group.binds = [...binds.values()];
    group.materialValues = [];
  }
  if (vrm.firstPerson) vrm.firstPerson.meshAnnotations = [{ mesh, firstPersonFlag: 'Auto' }];
  // 揺れは PhysBone で表す
  vrm.secondaryAnimation = { boneGroups: [], colliderGroups: [] };
  const compact = compactVrm(model, readView);
  return {
    vrm: compact ? packVrm(model, compact.chunks, compact.length) : packVrm(model, [binary, ...chunks], length),
    physBones, physBoneColliders: []
  };
}
