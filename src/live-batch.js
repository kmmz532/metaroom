// 動いていないメッシュをまとめて描き、描画呼び出しを減らす。static-batch.js と違い、動かない物を事前に選ばなくてよい。
// 元のメッシュは場面に残し、描画だけを止める。update() のたびに元のメッシュ・親・材質を調べ、変化があれば次のとおり分け直す。
//   メッシュが動く・隠れる（layers の変更を含む）・差し替わる: その物を外し、以後は自分で描く
//   親が動く・隠れる: その親の中だけでまとめ直し、まとめた物も親に従わせる
//   材質の値が変わる: 色の違う材質とは分け、同じ材質の物だけでまとめ直す
// update(camera) にカメラを渡すと、near（m）より遠いまとまりは8フレームに1度だけ調べる（変化の反映が最大8フレーム遅れる）。
// 材質の色は頂点に書き込み、色だけが違う物どうしも1つにする。画像を持つ材質は、同じ画像の物どうしに限る。
//   root: 対象の入れ物 / cell: まとめる範囲の1辺（m）。画面の外の範囲を描かないよう、範囲ごとに分ける。
//     頂点の少ない組は、分けても描画の回数が増えるだけなので、縦横 WIDE 倍の範囲で1つにする
//   near: 毎フレーム調べる距離（m）
//   deferred: true なら、作った時点ではまとめない。steps() を最後まで進めてまとめる（数千個を一度にまとめると描画が止まるため、フレームに分ける）
//   prepare(mesh): 省略可。まとめた物を描く材質の見本を渡すと、{ ready } を返す関数（context.render.prepareShaders）。
//     steps() は、ready になるまでその組をまとめずに待つ（材質のシェーダーが変わるため、すぐ描くと画面が止まる）
//   zoneOf(mesh): 省略可。違う値を返した物どうしは、まとめない（見えない部屋を描かない仕組みが、部屋ごとに分ける）
//   exclude: まとめないメッシュ（頻繁に出し入れすることが分かっている物）
// 元のメッシュは layer を移す。光線で部品を調べる場合は、mesh-ray.js の createMeshRay を使う
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BATCHED_LAYER } from './mesh-ray.js';

const noop = THREE.Object3D.prototype.onBeforeRender;
const world = new THREE.Vector3();
const toScope = new THREE.Matrix4();
const local = new THREE.Matrix4();
const eye = new THREE.Vector3();
const BATCHED = 1 << BATCHED_LAYER;
const FAR_INTERVAL = 8;
const STEP_MESHES = 100; // 1回で調べるメッシュの数
const WIDE = 4;
const SMALL_VERTICES = 6000; // 組の頂点がこれ以下なら、広い範囲で1つにする

function canBatch(mesh) {
  const { material, geometry } = mesh;
  return mesh.isMesh && !mesh.isSkinnedMesh && !mesh.isInstancedMesh && !mesh.isBatchedMesh &&
    mesh.visible && mesh.frustumCulled && mesh.matrixAutoUpdate && mesh.renderOrder === 0 && mesh.layers.mask === 1 &&
    mesh.onBeforeRender === noop && !mesh.customDepthMaterial && !mesh.customDistanceMaterial &&
    !Array.isArray(material) && !material.transparent && material.visible &&
    Object.keys(geometry.morphAttributes).length === 0 && geometry.drawRange.count === Infinity &&
    Object.values(geometry.attributes).every((attribute) => !attribute.isInterleavedBufferAttribute);
}

const attributeKey = ({ index, attributes }) => `${index ? 'i' : 'n'}:${Object.keys(attributes).sort()
  .map((name) => `${name}${attributes[name].itemSize}${attributes[name].array.constructor.name}${attributes[name].normalized}`).join()}`;

// 色を頂点に書き込める材質なら、色以外の値を並べた文字列を返す。書き込めなければ null
const BAKED_TYPES = new Set(['MeshStandardMaterial', 'MeshLambertMaterial', 'MeshBasicMaterial']);
const IDENTITY = new Set(['uuid', 'name', 'color', 'version', '_listeners']);
function bakeKey(material) {
  if (!BAKED_TYPES.has(material.type) || material.vertexColors || Object.hasOwn(material, 'onBeforeCompile')) return null;
  const values = [];
  for (const [name, value] of Object.entries(material)) {
    if (value?.isTexture) { values.push(name, value.uuid); continue; }
    if (!IDENTITY.has(name)) values.push(name, value);
  }
  return JSON.stringify(values);
}

const texturesOf = (material) => Object.values(material).filter((value) => value?.isTexture);
const isTextured = (material) => texturesOf(material).length > 0;

// 毎フレーム比べる材質の値。色を書き込んだ後や、まとめた後に変わると見た目が合わなくなるもの
const NUMBERS = ['version', 'opacity', 'roughness', 'metalness', 'emissiveIntensity', 'side', 'transparent', 'visible', 'wireframe', 'map', 'emissiveMap'];
const materialState = (material) => ({
  values: NUMBERS.map((name) => material[name]), color: material.color?.getHex(), r: material.color?.r, g: material.color?.g, b: material.color?.b,
  emissive: material.emissive?.clone()
});
const sameMaterial = (material, state) =>
  (!material.color || (material.color.r === state.r && material.color.g === state.g && material.color.b === state.b)) &&
  (!material.emissive || material.emissive.equals(state.emissive)) &&
  NUMBERS.every((name, i) => material[name] === state.values[i]);

// 数千個を毎フレーム比べるため、値を直接並べて比べる
class Place {
  constructor({ parent, position, quaternion, scale }) {
    this.parent = parent;
    this.px = position.x; this.py = position.y; this.pz = position.z;
    this.qx = quaternion.x; this.qy = quaternion.y; this.qz = quaternion.z; this.qw = quaternion.w;
    this.sx = scale.x; this.sy = scale.y; this.sz = scale.z;
  }
  same(object) {
    const { position, quaternion, scale } = object;
    return object.visible && object.parent === this.parent &&
      position.x === this.px && position.y === this.py && position.z === this.pz &&
      quaternion.x === this.qx && quaternion.y === this.qy && quaternion.z === this.qz && quaternion.w === this.qw &&
      scale.x === this.sx && scale.y === this.sy && scale.z === this.sz;
  }
}

export function createLiveBatches({ root, cell = 12, near = 16, exclude = [], deferred = false, prepare = null, zoneOf = null }) {
  const batches = new Set(); // { sources, mesh, nodes（途中の親）, materials（色を書き込んだ材質） }
  const excluded = new Set(exclude);
  const moving = new Set(); // 動いたことのある親。まとめる単位の境界にする
  const changing = new Set(); // 値が変わったことのある材質
  const bakedMaterials = new Map(); // bakeKey → 色を頂点から読む材質
  // 親と材質は多くのメッシュが共有するため、1回の update で1度だけ調べる
  const places = new Map(); // 親 → { state, tick, ok }
  const materials = new Map(); // 材質 → { state, tick, ok }
  let tick = 0;
  let serial = 0;

  function check(cache, key, same) {
    const entry = cache.get(key);
    if (entry.tick !== tick) {
      entry.tick = tick;
      entry.ok = same(key, entry.state);
    }
    return entry.ok;
  }
  const placeOk = (object) => check(places, object, (_, state) => state.same(object));
  const materialOk = (material) => changing.has(material) || check(materials, material, sameMaterial);

  // まとめる単位（root か、動いたことのある最も近い親）までの親を集める。root の外にあれば null
  function describe(mesh) {
    const chain = [];
    for (let node = mesh.parent; node; node = node.parent) {
      if (node === root || moving.has(node)) return { mesh, scope: node, chain };
      if (!node.visible) return null;
      chain.push(node);
    }
    return null;
  }
  function remember({ mesh, scope, chain }, baked) {
    for (const node of chain) if (!places.has(node)) places.set(node, { state: new Place(node), tick, ok: true });
    const { material, geometry, castShadow, receiveShadow } = mesh;
    if (!materials.has(material)) materials.set(material, { state: materialState(material), tick, ok: true });
    return {
      mesh, scope, chain, baked, material, geometry, castShadow, receiveShadow,
      version: geometry.attributes.position.version, place: new Place(mesh)
    };
  }
  const ownOk = (source) => {
    const { mesh, geometry } = source;
    return mesh.layers.mask === BATCHED && mesh.material === source.material && mesh.geometry === geometry &&
      geometry.attributes.position.version === source.version && source.place.same(mesh) &&
      mesh.castShadow === source.castShadow && mesh.receiveShadow === source.receiveShadow && mesh.renderOrder === 0 &&
      (source.baked || !source.material.transparent);
  };
  function unchanged({ sources, nodes, materials: used }) {
    for (const node of nodes) if (!placeOk(node)) return false;
    for (const material of used) if (!materialOk(material)) return false;
    for (const source of sources) if (!ownOk(source)) return false;
    return true;
  }

  // 位置と法線と色（画像を使う材質は、画像の位置も）だけの、番号付きの形に揃える
  function bake(geometry, { r, g, b }, textured) {
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal' && !(textured && name === 'uv')) geometry.deleteAttribute(name);
    const { count } = geometry.attributes.position;
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    if (!geometry.index) geometry.setIndex(Array.from({ length: count }, (_, i) => i));
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  // uv を2組使う材質や、uv のない形は、色を書き込まずにまとめる
  const bakes = ({ material, geometry }) => !isTextured(material) || (geometry.attributes.uv && texturesOf(material).every(({ channel }) => channel === 0));
  function bakedMaterial(key, material) {
    if (!bakedMaterials.has(key)) {
      const copy = material.clone();
      copy.color.set(0xffffff);
      copy.vertexColors = true;
      bakedMaterials.set(key, copy);
    }
    return bakedMaterials.get(key);
  }

  // 色を頂点から読む材質の見本を用意に出す。材質ごとに { ready } を返す
  const tickets = new Map(); // bakeKey → { ready }
  function request(key, { material, castShadow, receiveShadow }) {
    if (tickets.has(key)) return;
    const shape = new THREE.BufferGeometry();
    const names = ['position', 'normal', ...(isTextured(material) ? ['uv'] : []), 'color'];
    for (const name of names) shape.setAttribute(name, new THREE.BufferAttribute(new Float32Array(name === 'uv' ? 6 : 9), name === 'uv' ? 2 : 3));
    const sample = new THREE.Mesh(shape, bakedMaterial(key, material));
    Object.assign(sample, { castShadow, receiveShadow });
    tickets.set(key, prepare(sample));
  }

  // root の行列は更新済みとする。waits なら、材質の用意を待つ
  function* buildSteps(meshes, waits = false) {
    const buckets = new Map();
    const bakeKeys = new Map();
    let count = 0;
    for (const mesh of meshes) {
      if (++count % STEP_MESHES === 0) yield;
      const found = describe(mesh);
      if (!found) continue;
      const { material } = mesh;
      if (!bakeKeys.has(material)) bakeKeys.set(material, changing.has(material) ? null : bakeKey(material));
      const color = bakes(mesh) ? bakeKeys.get(material) : null;
      world.setFromMatrixPosition(mesh.matrixWorld);
      const key = [
        found.scope.uuid, color ?? material.uuid + attributeKey(mesh.geometry), mesh.castShadow, mesh.receiveShadow, zoneOf?.(mesh),
        Math.floor(world.x / (cell * WIDE)), Math.floor(world.z / (cell * WIDE))
      ].join('|');
      if (!buckets.has(key)) buckets.set(key, { color, vertices: 0, cells: new Map() });
      const bucket = buckets.get(key), at = `${Math.floor(world.x / cell)}|${Math.floor(world.z / cell)}`;
      bucket.vertices += mesh.geometry.attributes.position.count;
      if (!bucket.cells.has(at)) bucket.cells.set(at, []);
      bucket.cells.get(at).push(found);
    }
    const groups = [...buckets.values()].flatMap(({ color, vertices, cells }) =>
      (vertices <= SMALL_VERTICES ? [[...cells.values()].flat()] : [...cells.values()]).map((list) => ({ color, list }))
    ).filter(({ list }) => list.length > 1);
    if (waits && prepare) for (const { color, list } of groups) if (color) request(color, list[0].mesh);
    for (const { color, list } of groups) {
      if (waits) while (color && tickets.get(color)?.ready === false) yield 'wait';
      join(color, list);
      yield;
    }
  }
  function build(meshes) {
    for (const _ of buildSteps(meshes));
  }
  function join(color, list) {
    const [{ scope, mesh: { material, castShadow, receiveShadow } }] = list;
    scope.updateWorldMatrix(true, false); // 組み立ての間に動く物（乗り物の中など）では、部品と同じ時点の位置を使う
    toScope.copy(scope.matrixWorld).invert();
    const parts = [];
    const sources = [];
    for (const found of list) {
      // 分けて進める間に変化した物は、今の状態で判断する
      if (!canBatch(found.mesh)) continue;
      found.mesh.updateWorldMatrix(true, false);
      local.multiplyMatrices(toScope, found.mesh.matrixWorld);
      if (local.determinant() <= 0) continue; // 裏返しの物は、まとめると面の向きが逆になる
      // clone() は元の形（BoxGeometry など）を作り直してから写すため、BufferGeometry へ直接写す
      const part = new THREE.BufferGeometry().copy(found.mesh.geometry);
      part.clearGroups();
      if (color) bake(part, found.mesh.material.color, isTextured(material));
      parts.push(part.applyMatrix4(local));
      sources.push(remember(found, Boolean(color)));
    }
    const geometry = parts.length > 1 ? mergeGeometries(parts, false) : null;
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, color ? bakedMaterial(color, material) : material);
    Object.assign(mesh, { castShadow, receiveShadow, matrixAutoUpdate: false });
    mesh.userData.liveBatch = true;
    // 光線には、まとめた物ではなく元の部品を返す。元の部品を直接調べる光線（mesh-ray.js）には当たらない
    mesh.raycast = (ray, hits) => {
      if (!ray.layers.isEnabled(BATCHED_LAYER)) for (const source of sources) source.mesh.raycast(ray, hits);
    };
    for (const source of sources) {
      source.mesh.layers.mask = BATCHED;
      source.mesh.matrixAutoUpdate = false;
    }
    scope.add(mesh);
    mesh.updateWorldMatrix(false, false);
    geometry.computeBoundingSphere();
    batches.add({
      turn: serial++ % FAR_INTERVAL, sources, mesh, nodes: new Set(sources.flatMap(({ chain }) => chain)),
      materials: new Set(color ? sources.map((source) => source.material) : [])
    });
  }
  function split(batch) {
    batches.delete(batch);
    batch.mesh.removeFromParent();
    batch.mesh.geometry.dispose();
    for (const { mesh } of batch.sources) {
      if (mesh.layers.mask === BATCHED) mesh.layers.mask = 1; // ほかの仕組みが隠した物（camera-cutaway.js）は、隠したままにする
      mesh.matrixAutoUpdate = true;
    }
  }

  function* steps({ exclude: more = [], waits = true } = {}) {
    for (const mesh of more) excluded.add(mesh);
    root.updateWorldMatrix(true, true);
    const candidates = [];
    root.traverse((mesh) => {
      if (!excluded.has(mesh) && canBatch(mesh)) candidates.push(mesh);
    });
    yield* buildSteps(candidates, waits);
  }
  if (!deferred) for (const _ of steps());

  return {
    // まだまとめていない物を、少しずつまとめるジェネレーターを返す。後から加わった物があれば、もう一度呼ぶ。終わる前に update() を呼ばない。
    // 材質の用意を待つ間は 'wait' を yield する。まだ画面に描いていないなら、waits: false で待たずに進める。exclude には、後から加わったまとめない物を渡す
    steps,
    // 描画の直前に呼ぶ
    update(camera = null) {
      tick++;
      if (camera) eye.setFromMatrixPosition(camera.matrixWorld);
      const due = ({ turn, mesh }) => {
        if (!camera || tick % FAR_INTERVAL === turn) return true;
        const { center, radius } = mesh.geometry.boundingSphere;
        return world.copy(center).applyMatrix4(mesh.matrixWorld).distanceTo(eye) < near + radius;
      };
      const broken = [];
      for (const batch of batches) if (due(batch) && !unchanged(batch)) broken.push(batch);
      if (broken.length === 0) return;
      const rest = [];
      for (const { sources } of broken) {
        for (const source of sources) {
          if (!ownOk(source)) continue;
          // 親の変化は、最も外側の親から境界にすれば、中の物は互いに動かない
          for (const node of source.chain) if (!placeOk(node)) moving.add(node);
          if (source.baked && !materialOk(source.material)) changing.add(source.material);
          rest.push(source.mesh);
        }
      }
      for (const batch of broken) split(batch);
      root.updateWorldMatrix(true, true);
      build(rest.filter(canBatch));
    },
    // まとめたメッシュの数と、まとめられている元のメッシュの数
    stats: () => ({ batches: batches.size, sources: [...batches].reduce((sum, { sources }) => sum + sources.length, 0) }),
    dispose() {
      for (const batch of [...batches]) split(batch);
      for (const material of bakedMaterials.values()) material.dispose();
      bakedMaterials.clear();
    }
  };
}
