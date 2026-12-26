// VRM 0.x のメッシュ・骨・絵をまとめ直す共通処理。PC版（pc-model.js）とQuest版（quest-model.js）が使う
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { hideShape } from './plan.js';
import { compactVrm } from '../avatar-customize/vrm-compact.js';
import { packVrm, readVrm } from '../avatar-customize/vrm-export.js';

const BLEED = 16; // 絵の縁の色を、何画素外まで広げるか
const GUTTER = 6; // 縮小表示で隣の絵がにじまないための余白（画素）
const MIN_AREA = 192; // 絵を移すときの最小の幅と高さ（元の絵の画素）
// 揺れる骨1本が、元の向きから傾ける角度の上限（度）。コライダーより軽く、コライダーのないQuest版でも、
// 揺れが体を突き抜けたり暴れたりするのを抑える。脚に当たるスカートは、座ったときの脚に沿えるだけ広くする
const MAX_ANGLE = 45;
const MAX_SKIRT_ANGLE = 90;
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

// 揺れる骨を、上限に収まる数へ減らす。束ごとに根元を残し、余裕の分だけ長い束の途中の骨も残す。
// 上限を超える束は、短いものから揺れをやめる。weighted は、メッシュが使う骨の番号
// PhysBone の起点は、計算の対象に含まれる。頭や腰を起点にすると、束が1本のときに体ごと揺れ、
// 複数の PhysBone が同じ骨を取り合うため、束の親には専用の骨（holders）を挟む。束が1本なら、その根元を起点にする
// 戻り値: moved（なくす骨 → 重みの移し先）、links（親が変わる骨）、holders（加える骨）、PhysBone とコライダーの設定
export function planSprings(model, weighted, limits) {
  const secondary = model.extensions?.VRM?.secondaryAnimation;
  const { nodes } = model;
  const moved = new Map();
  const links = [];
  if (!secondary?.boneGroups?.length) return { moved, links, holders: [], physBones: [], physBoneColliders: [] };
  const parentOf = new Map();
  nodes.forEach((node, i) => { for (const child of node.children ?? []) parentOf.set(child, i); });
  const step = (bone) => nodes[bone].translation ?? [0, 0, 0];
  const isUsed = (bone) => weighted.has(bone) || (nodes[bone].children ?? []).some(isUsed);
  const strands = secondary.boneGroups.flatMap((group, order) => (group.bones ?? []).filter(isUsed).map((root) => {
    const chain = [root];
    for (let bone = nodes[root].children?.[0]; bone !== undefined; bone = nodes[bone].children?.[0]) chain.push(bone);
    const length = chain.slice(1).reduce((sum, bone) => sum + Math.hypot(...step(bone)), 0);
    return { order, root, parent: parentOf.get(root), chain, length: length || 0.07, count: 1 };
  }));
  if (strands.some(({ parent }) => parent === undefined)) throw new Error('Spring bone root has no parent');
  // 起点の骨も、影響を受ける骨に数える
  const componentOf = ({ order, parent }) => `${order}:${parent}`;
  const kept = [];
  const components = new Map();
  let transforms = 0;
  for (const strand of [...strands].sort((a, b) => b.length - a.length)) {
    const key = componentOf(strand);
    const added = Number(!components.has(key));
    if (components.size + added > limits.physBones || transforms + 1 + added > limits.physBoneTransforms) continue;
    if (added) components.set(key, []);
    components.get(key).push(strand);
    kept.push(strand);
    transforms += 1 + added;
  }
  for (; transforms < limits.physBoneTransforms; transforms++) {
    const longest = kept.filter(({ chain, count }) => count < chain.length)
      .sort((a, b) => b.length / b.count - a.length / a.count)[0];
    if (!longest) break;
    longest.count++;
  }
  const move = (bone, target, stay) => {
    for (const child of nodes[bone].children ?? []) {
      if (!stay.has(child)) moved.set(child, target);
      move(child, stay.has(child) ? child : target, stay);
    }
  };
  for (const strand of strands) {
    if (!kept.includes(strand)) {
      moved.set(strand.root, strand.parent);
      move(strand.root, strand.parent, new Set());
      continue;
    }
    // 残す骨は、束の中でなるべく等間隔にする
    const { chain, count } = strand;
    const indices = Array.from({ length: count }, (_, i) => Math.floor(i * chain.length / count));
    const offset = (from, to) => chain.slice(from + 1, to + 1).reduce((sum, bone) => sum.map((v, k) => v + step(bone)[k]), [0, 0, 0]);
    move(strand.root, strand.root, new Set(indices.map((i) => chain[i])));
    for (let i = 1; i < count; i++)
      links.push({ bone: chain[indices[i]], parent: chain[indices[i - 1]], translation: offset(indices[i - 1], indices[i]) });
    const last = indices.at(-1);
    strand.tip = offset(last, chain.length - 1);
    if (last === chain.length - 1) {
      // 先のない骨には、VRM 0.x と同じ 7 cm の仮の先端を付ける
      const own = nodes[chain[last]].translation ?? [0, 1, 0];
      const distance = Math.hypot(...own) || 1;
      strand.tip = own.map((value) => value / distance * 0.07);
    }
  }
  // 判定の数は「揺れる骨 × コライダー」。束どうしで順番に、大きいコライダーから上限まで割り当てる。
  // 手足の片方だけに判定が付くと左右で動きが変わるため、左右は組で扱う。腕は最後に回す
  const sizeOf = (members) => Number(members.length > 1) + members.reduce((sum, { count }) => sum + count, 0);
  const capsules = limits.physBoneColliders ? (secondary.colliderGroups ?? []).map((group) => fitCapsule(nodes, group)) : [];
  const usedColliders = new Map();
  const assigned = new Map([...components.keys()].map((key) => [key, []]));
  let checks = 0;
  // 球をカプセルにまとめると、元の形より太くなる。止まっている揺れる骨へ食い込むと押し合い続けて震えるため、その分を細くする
  const at = (bone) => bone === undefined ? [0, 0, 0] : at(parentOf.get(bone)).map((value, k) => value + step(bone)[k]);
  const keepClear = (capsule, members) => {
    // コライダーの z は glTF と逆向き
    const flip = ([x, y, z]) => [x, y, -z];
    const center = at(capsule.bone).map((value, k) => value + flip(capsule.position)[k]);
    const axis = flip(capsule.axis);
    const half = Math.max(0, capsule.height / 2 - capsule.radius);
    for (const { order, chain } of members) for (const bone of chain.slice(1)) {
      const gap = at(bone).map((value, k) => value - center[k]);
      const along = Math.max(-half, Math.min(half, gap.reduce((sum, value, k) => sum + value * axis[k], 0)));
      const free = Math.hypot(...gap.map((value, k) => value - axis[k] * along)) - (secondary.boneGroups[order].hitRadius ?? 0);
      capsule.radius = Math.max(capsule.thinnest, Math.min(capsule.radius, free));
    }
    if (capsule.height) capsule.height = (half + capsule.radius) * 2;
  };
  const limbOf = (index) => /^(?:left|right)(.+)$/.exec(
    model.extensions.VRM.humanoid.humanBones.find(({ node }) => node === secondary.colliderGroups[index].node)?.bone ?? '')?.[1];
  const wanted = [...components].flatMap(([key, members]) => {
    const indices = (secondary.boneGroups[members[0].order].colliderGroups ?? []).filter((index) => capsules[index]);
    return [...Map.groupBy(indices, (index) => limbOf(index) ?? index)].map(([limb, set]) => ({
      key, set, arm: /Arm|Hand/.test(limb), cost: set.length * sizeOf(members),
      radius: Math.max(...set.map((index) => capsules[index].radius))
    })).sort((a, b) => a.arm - b.arm || b.radius - a.radius).map((entry, turn) => ({ ...entry, turn }));
  }).sort((a, b) => a.arm - b.arm || a.turn - b.turn);
  for (const { key, set, cost } of wanted) {
    const added = set.filter((index) => !usedColliders.has(index));
    if (checks + cost > limits.physBoneChecks || usedColliders.size + added.length > limits.physBoneColliders) continue;
    for (const index of added) usedColliders.set(index, usedColliders.size);
    assigned.get(key).push(...set.map((index) => usedColliders.get(index)));
    for (const index of set) keepClear(capsules[index], components.get(key));
    checks += cost;
  }
  const holders = [];
  const head = model.extensions.VRM.humanoid.humanBones.find(({ bone }) => bone === 'head')?.node;
  const isOnHead = (bone) => bone !== undefined && (bone === head || isOnHead(parentOf.get(bone)));
  const physBones = [...components].map(([key, members]) => {
    const [{ order, parent }] = members;
    const group = secondary.boneGroups[order];
    let root = nodes[members[0].root].name;
    if (members.length > 1) {
      root = `Spring ${holders.length + 1}`;
      holders.push({ name: root, parent, bones: members.map((member) => member.root) });
    }
    const stiffiness = Math.max(0, group.stiffiness ?? 1);
    const drag = Math.min(1, Math.max(0, group.dragForce ?? 0.4));
    const { x = 0, y = -1, z = 0 } = group.gravityDir ?? {};
    return {
      root,
      pull: stiffiness / (stiffiness + 4),
      momentum: (1 - drag) * 0.65,
      stiffness: drag * 0.5,
      gravity: Math.min(1, Math.max(0, group.gravityPower ?? 0)) * (-y / (Math.hypot(x, y, z) || 1)),
      gravityFalloff: 0.5,
      maxAngle: (group.colliderGroups ?? []).some((index) => limbOf(index) === 'UpperLeg') ? MAX_SKIRT_ANGLE : MAX_ANGLE,
      touchable: isOnHead(parent), // 髪は、自分やほかの人の手で触ると揺れる
      radius: group.hitRadius ?? 0,
      colliders: assigned.get(key),
      endpoint: [0, 1, 2].map((axis) => members.reduce((sum, { tip }) => sum + tip[axis], 0) / members.length)
    };
  });
  return { moved, links, holders, physBones, physBoneColliders: [...usedColliders.keys()].map((index) => {
    const { node, position, radius, height, axis } = capsules[index];
    return { node, position, radius, height, axis };
  }),
    counts: { physBones: physBones.length, physBoneTransforms: [...components.values()].reduce((sum, members) => sum + sizeOf(members), 0),
      physBoneColliders: usedColliders.size, physBoneChecks: checks } };
}

// 並んだ球のコライダーを、1本のカプセルにまとめる。height は両端の半球を含む長さ
function fitCapsule(nodes, { node, colliders = [] }) {
  if (!colliders.length) return null;
  const points = colliders.map(({ offset = {}, radius = 0 }) => ({ at: [offset.x ?? 0, offset.y ?? 0, offset.z ?? 0], radius }));
  let axis = [0, 1, 0];
  let longest = 0;
  for (const a of points) for (const b of points) {
    const gap = b.at.map((value, k) => value - a.at[k]);
    const length = Math.hypot(...gap);
    if (length > longest) { longest = length; axis = gap.map((value) => value / length); }
  }
  const position = [0, 1, 2].map((k) => (Math.min(...points.map(({ at }) => at[k])) + Math.max(...points.map(({ at }) => at[k]))) / 2);
  let half = 0;
  let spread = 0;
  for (const { at } of points) {
    const gap = at.map((value, k) => value - position[k]);
    const along = gap.reduce((sum, value, k) => sum + value * axis[k], 0);
    half = Math.max(half, Math.abs(along));
    spread = Math.max(spread, Math.hypot(...gap.map((value, k) => value - axis[k] * along)));
  }
  const radius = Math.max(...points.map((point) => point.radius)) + spread / 2;
  // thinnest: 細くするときの下限
  return { bone: node, node: nodes[node].name, position, radius, thinnest: radius / 2, height: half ? (half + radius) * 2 : 0, axis };
}

// 頂点の列を持つ部品。joints は骨の番号、targets は表情などのモーフ（名前 → 位置の差）
const emptyPart = (source) => ({ ...source, position: [], normal: [], uv: [], joints: [], weights: [],
  targets: new Map([...source.targets.keys()].map((name) => [name, []])), indices: [] });

// keep: 表情のほかに残すモーフの名前 / bake: 形に焼き込むモーフ（名前 → 強さ） / skip: 読まないメッシュの名前
export function readParts(model, readView, { keep = new Set(), bake = {}, skip = new Set() } = {}) {
  const inverse = new Map(); // 骨の番号 → 逆バインド行列
  const bindings = new Map(); // `${mesh}:${index}` → まとめたモーフの名前
  const signatures = new Map();
  const groups = model.extensions.VRM.blendShapeMaster?.blendShapeGroups ?? [];
  const usedBy = (mesh, index) => JSON.stringify(groups.flatMap(({ binds = [] }, group) =>
    binds.filter((bind) => bind.mesh === mesh && bind.index === index).map(({ weight }) => [group, weight])));
  const parts = [];
  for (const node of model.nodes) {
    if (node.mesh === undefined || skip.has(node.name)) continue;
    if (node.skin === undefined) throw new Error(`VRChat export needs a skinned mesh: ${node.name}`);
    const mesh = model.meshes[node.mesh];
    const skin = model.skins[node.skin];
    const matrices = readAccessor(model, readView, skin.inverseBindMatrices);
    for (const [i, bone] of skin.joints.entries())
      if (!inverse.has(bone)) inverse.set(bone, matrices.slice(i * 16, i * 16 + 16));
    for (const primitive of mesh.primitives) {
      if (primitive.indices === undefined || (primitive.mode ?? 4) !== 4 || primitive.extensions)
        throw new Error(`VRChat export does not support the geometry of ${node.name}`);
      const read = (name) => readAccessor(model, readView, primitive.attributes[name]);
      const position = read('POSITION');
      const targets = new Map();
      let expressive = false;
      for (const [index, { POSITION }] of (primitive.targets ?? []).entries()) {
        if (POSITION === undefined) continue;
        const delta = readAccessor(model, readView, POSITION);
        const signature = usedBy(node.mesh, index);
        const original = mesh.extras?.targetNames?.[index] ?? primitive.extras?.targetNames?.[index] ?? `morph ${index}`;
        if (signature === '[]' && !keep.has(original)) {
          const weight = bake[original] ?? node.weights?.[index] ?? mesh.weights?.[index] ?? 0;
          if (weight) for (let i = 0; i < position.length; i++) position[i] += delta[i] * weight;
          continue;
        }
        // 同じ名前でも使われ方が異なるモーフは、別のものとして残す
        let name = original;
        while (signatures.has(name) && signatures.get(name) !== signature) name += ` ${node.name}`;
        signatures.set(name, signature);
        if (signature !== '[]') {
          bindings.set(`${node.mesh}:${index}`, name);
          expressive = true;
        }
        targets.set(name, delta);
      }
      parts.push({
        name: node.name, mesh: node.mesh, material: primitive.material, targets, expressive, position,
        normal: read('NORMAL'), uv: read('TEXCOORD_0'), weights: read('WEIGHTS_0'),
        joints: read('JOINTS_0').map((joint) => skin.joints[joint]),
        indices: readAccessor(model, readView, primitive.indices)
      });
    }
  }
  return { parts, inverse, bindings };
}

export function weightedBones(parts) {
  const used = new Set();
  for (const part of parts) part.weights.forEach((weight, i) => { if (weight > 0) used.add(part.joints[i]); });
  return used;
}

export const moveWeights = (parts, moved) => parts.map((part) => ({ ...part, joints: part.joints.map((bone) => moved.get(bone) ?? bone) }));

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
export function cutTransparent(part, image, cutoff) {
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

// 形・法線・絵・表情のずれを長さ（m）に換算し、どの部品も同じずれまで面を減らす
const CLOSE_ENOUGH = 0.985; // 上限のこの割合まで使えたら、探すのをやめる
export function simplify(parts, limit) {
  const faces = new Set(parts.filter(({ expressive }) => expressive).map(({ material }) => material));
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
        if (total(result) >= limit * CLOSE_ENOUGH) break;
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
export function foldHidden(part, name) {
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

// 半透明の絵を薄い層に分けて重ねる。層を順に開くと、濃さを段階的に変えられる
// counts: 表情の名前 → 層の数 / 戻り値の layers: 1層目のモーフ → 2層目以降のモーフ
export function stackLayers(parts, { opened, openedBy, groups, counts }) {
  const layers = new Map();
  const divided = new Map(); // 材質 → 層の数
  const stacked = parts.flatMap((part) => {
    const count = opened.has(part.material) ? counts[groups[opened.get(part.material)].name] ?? 1 : 1;
    if (count === 1) return [part];
    const name = openedBy(part);
    const names = Array.from({ length: count - 1 }, (_, i) => `${name} ${i + 2}`);
    layers.set(name, names);
    divided.set(part.material, count);
    return [part, ...names.map((layer) => ({ ...structuredClone(part), layer,
      targets: new Map([...part.targets].map(([key, delta]) => [key === name ? layer : key, Float32Array.from(delta)])) }))];
  });
  return { parts: stacked, layers, divided };
}

// count 枚を重ねたときに、元の濃さになる絵
export function thinImage(image, opacity, count) {
  const data = Uint8ClampedArray.from(image.data);
  for (let i = 3; i < data.length; i += 4) data[i] = 255 * (1 - (1 - data[i] / 255 * opacity) ** (1 / count));
  return { width: image.width, height: image.height, data };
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
export function buildAtlas(parts, images, tints, transparent, atlasSize = 2048) {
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
    return { material: part.material, parts: [part], face: Boolean(part.expressive), bounds: [x0, y0, x1, y1] };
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
      h: Math.ceil((item.bounds[3] - item.bounds[1]) * scaleOf(item)) + GUTTER * 2 })), atlasSize);
  }
  const data = new Uint8ClampedArray(atlasSize * atlasSize * 4);
  const filled = new Uint8Array(atlasSize * atlasSize);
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
        const to = ((spot.y + y) * atlasSize + spot.x + x) * 4;
        if (alpha > 0.1) filled[to / 4] = 1;
        for (let c = 0; c < 3; c++) data[to + c] = (alpha > 0.001 ? sum[c] / alpha : plain[c]) * tint[c];
        data[to + 3] = blended ? alpha * 255 * tint[3] : 255;
      }
    for (const part of members) {
      const { width, height } = image;
      for (let i = 0; i < part.uv.length; i += 2) {
        part.uv[i] = (spot.x + GUTTER + (part.uv[i] * width - bounds[0]) * ratio) / atlasSize;
        part.uv[i + 1] = (spot.y + GUTTER + (part.uv[i + 1] * height - bounds[1]) * ratio) / atlasSize;
      }
    }
  }
  bleedColors(data, filled, atlasSize);
  return { data, width: atlasSize, height: atlasSize };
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

// 元の VRM を開き、書き換えに使う道具をまとめる
export async function openVrm(bytes) {
  await MeshoptSimplifier.ready;
  const { model, binary } = readVrm(bytes);
  if (!model.extensions.VRM?.materialProperties) throw new Error('VRChat export needs a VRM 0.x avatar');
  const views = model.bufferViews.map(({ byteOffset = 0, byteLength }) => binary.subarray(byteOffset, byteOffset + byteLength));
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
  const readView = (index) => views[index];
  return {
    model, append, readView,
    // 影の絵が元の絵と別の材質か
    hasShadeImage(material) {
      const { _MainTex, _ShadeTexture } = model.extensions.VRM.materialProperties[material].textureProperties;
      return _ShadeTexture !== undefined && _ShadeTexture !== _MainTex;
    },
    imageOf(material, slot = '_MainTex') {
      const { textureProperties } = model.extensions.VRM.materialProperties[material];
      const image = model.images[model.textures[textureProperties[slot]].source];
      return new Blob([views[image.bufferView]], { type: image.mimeType });
    },
    pack() {
      const compact = compactVrm(model, readView);
      return compact ? packVrm(model, compact.chunks, compact.length) : packVrm(model, [binary, ...chunks], length);
    }
  };
}

// 材質の色を透明から変えて見せる絵（頬の赤みなど）について、見える色と、開くモーフの名前を調べる
export function readTints(model, materials, bindings) {
  const vrm = model.extensions.VRM;
  const groups = vrm.blendShapeMaster?.blendShapeGroups ?? [];
  const tints = new Map();
  const opened = new Map();
  for (const material of materials) {
    const properties = vrm.materialProperties[material];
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
  return { tints, opened, openedBy };
}

export async function addAtlas(vrm, atlas, name, codec) {
  const { model, append } = vrm;
  const png = await codec.encode(atlas);
  const image = model.images.push({ name, mimeType: 'image/png', bufferView: append(new Uint8Array(await png.arrayBuffer())) }) - 1;
  const sampler = (model.samplers ??= []).push({ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }) - 1;
  return model.textures.push({ sampler, source: image }) - 1;
}

export function addMaterial({ model }, { name, parts, blend, texture }) {
  const { materialProperties } = model.extensions.VRM;
  const base = structuredClone(materialProperties[parts[0].material]);
  const doubleSided = parts.some((part) => materialProperties[part.material].floatProperties._CullMode === 0);
  Object.assign(base, { name, renderQueue: blend ? 3000 : 2000, textureProperties: { _MainTex: texture, _ShadeTexture: texture } });
  Object.assign(base.floatProperties, { _BlendMode: blend ? 2 : 0, _CullMode: doubleSided ? 0 : 2, _OutlineWidthMode: 0, _OutlineWidth: 0 });
  base.vectorProperties = { _Color: [1, 1, 1, 1], _ShadeColor: [1, 1, 1, 1] };
  base.keywordMap = blend ? { _ALPHABLEND_ON: true } : {};
  base.tagMap = { RenderType: blend ? 'Transparent' : 'Opaque' };
  materialProperties.push(base);
  model.materials.push({ name, doubleSided, alphaMode: blend ? 'BLEND' : 'OPAQUE',
    pbrMetallicRoughness: { baseColorTexture: { index: texture }, metallicFactor: 0, roughnessFactor: 0.9 },
    extensions: { KHR_materials_unlit: {} } });
  return model.materials.length - 1;
}

// メッシュをすべて meshes（{ name, primitives: [{ material, parts }] }）に置き換える
// hides: 部品を隠すモーフの名前 / layers: stackLayers の結果
export function replaceMeshes({ model, append }, meshes, { inverse, bindings, moved, links, holders, hides = new Set(), layers = new Map() }) {
  const vrm = model.extensions.VRM;
  const accessor = (entry) => model.accessors.push(entry) - 1;
  const all = meshes.flatMap(({ primitives }) => primitives.flatMap(({ parts }) => parts));
  const used = weightedBones(all);
  const bones = [...inverse.keys()].filter((bone) => used.has(bone));
  const jointIndex = new Map(bones.map((bone, index) => [bone, index]));
  const primitiveOf = ({ material, parts }, morphs) => {
    const part = joinParts(parts, morphs);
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
      mode: 4, material,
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
        const indices = { componentType: 5125, bufferView: append(Uint32Array.from(vertices)) };
        const sparse = (data) => ({ componentType: 5126, count, type: 'VEC3',
          sparse: { count: vertices.length, indices: { ...indices }, values: { bufferView: append(data) } } });
        return {
          POSITION: accessor({ ...sparse(values), min: range.map(([min]) => min), max: range.map(([, max]) => max) }),
          // 隠した印として、法線を短くする。Unity のシェーダーは、法線の短い頂点の面を描かない
          ...(hides.has(name) && { NORMAL: accessor(sparse(Float32Array.from(vertices.flatMap((i) =>
            [0, 1, 2].map((k) => part.normal[i * 3 + k] * -0.99))))) })
        };
      }) })
    };
  };
  const removed = new Set(moved.keys());
  model.nodes.forEach((node, index) => {
    if (node.mesh === undefined) return;
    delete node.mesh;
    delete node.skin;
    delete node.weights;
    if (!node.children?.length && !inverse.has(index)) removed.add(index);
  });
  for (const { bone, parent, translation } of links) {
    model.nodes[bone].translation = translation;
    model.nodes[parent].children = [...(model.nodes[parent].children ?? []).filter((child) => !removed.has(child)), bone];
  }
  for (const { name, parent, bones: held } of holders) {
    const holder = model.nodes.push({ name, translation: [0, 0, 0], children: held }) - 1;
    model.nodes[parent].children = [...model.nodes[parent].children.filter((child) => !held.includes(child)), holder];
  }
  const built = meshes.map(({ name, primitives }) => {
    const morphs = [...new Set(primitives.flatMap(({ parts }) => parts.flatMap(({ targets }) => [...targets.keys()])))];
    const mesh = model.meshes.push({ name, primitives: primitives.map((primitive) => primitiveOf(primitive, morphs)),
      extras: { targetNames: morphs } }) - 1;
    model.scenes[model.scene ?? 0].nodes.push(model.nodes.push({ name, mesh, skin: 0 }) - 1);
    return { mesh, morphs };
  });
  const matrices = new Float32Array(bones.flatMap((bone) => [...inverse.get(bone)]));
  const next = removeNodes(model, removed);
  model.skins = [{ joints: bones.map((bone) => next.get(bone)),
    inverseBindMatrices: accessor({ componentType: 5126, count: bones.length, type: 'MAT4', bufferView: append(matrices) }) }];
  for (const group of vrm.blendShapeMaster?.blendShapeGroups ?? []) {
    const weights = new Map();
    for (const { mesh, index, weight } of group.binds ?? []) {
      const name = bindings.get(`${mesh}:${index}`);
      if (name) for (const key of [name, ...layers.get(name) ?? []]) weights.set(key, weight);
    }
    group.binds = built.flatMap(({ mesh, morphs }) => [...weights].filter(([name]) => morphs.includes(name))
      .map(([name, weight]) => ({ mesh, index: morphs.indexOf(name), weight })));
    group.materialValues = [];
  }
  if (vrm.firstPerson) vrm.firstPerson.meshAnnotations = built.map(({ mesh }) => ({ mesh, firstPersonFlag: 'Auto' }));
  // 揺れは PhysBone で表す
  vrm.secondaryAnimation = { boneGroups: [], colliderGroups: [] };
}

// 骨ごとに、畳む先（最も近い人体の骨の関節）の位置を求める
export function anchorsOf(model) {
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

export function addHideShape(part, anchors) {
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

export const countTriangles = (parts) => parts.reduce((sum, { indices }) => sum + indices.length / 3, 0);
