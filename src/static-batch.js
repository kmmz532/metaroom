import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';

// 動かない什器のメッシュを、同じマテリアルごとに1つへまとめ、描画呼び出しの回数を減らす。
// ほかのモジュールが参照するオブジェクト（export された物と、その中の配列・Map・オブジェクトにある物）は、
// 表示の切り替え・移動・マテリアルの差し替えに使用されるため、まとめずに残す。
// 参照されているグループ（壁の面・扉・移動できる家具など）は境界とし、まとめたメッシュはその中に置く。

// 動かない什器の行列の毎フレームの再計算を止める。userData.moving が true の物（扉・羽根など）だけは止めない。
// 動く部品を作る・動かすプラグインが、その部品に userData.moving = true を付ける
export function freezeStatic(roots) {
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((object) => {
      object.matrixAutoUpdate = object.userData.moving === true;
    });
  }
}

// モジュールの export から、参照されている Object3D を集める
export function collectReferencedObjects(modules) {
  const found = new Set();
  const seen = new Set();
  const visit = (value, depth) => {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 4) return;
    seen.add(value);
    if (value.isObject3D) {
      found.add(value);
      return;
    }
    if (value.isMaterial || value.isTexture || value.isBufferGeometry || ArrayBuffer.isView(value)) return;
    const children = value instanceof Map || value instanceof Set ? value.values() : Object.values(value);
    for (const child of children) visit(child, depth + 1);
  };
  for (const module of modules) for (const value of Object.values(module)) visit(value, 0);
  return found;
}

function canMerge(mesh, referenced) {
  return (
    mesh.isMesh &&
    !mesh.isSkinnedMesh &&
    !mesh.isInstancedMesh &&
    !referenced.has(mesh) &&
    mesh.children.length === 0 &&
    mesh.visible &&
    !Array.isArray(mesh.material) &&
    !mesh.material.transparent &&
    mesh.renderOrder === 0 &&
    !mesh.name &&
    !mesh.onBeforeRender.length &&
    Object.keys(mesh.userData).length === 0 &&
    Object.keys(mesh.geometry.morphAttributes).length === 0
  );
}

// 結合できる頂点属性の組み合わせごとに分ける
const geometryKey = (geometry) => `${geometry.index ? 'i' : 'n'}:${Object.keys(geometry.attributes).sort().join(',')}`;

// 境界の中にある、結合できるメッシュを集める。動く物・隠れている物・参照されている物の中には入らない
function collectScope(scope, referenced, out) {
  for (const child of scope.children) {
    if (referenced.has(child) || child.matrixAutoUpdate) continue;
    if (child.isMesh) {
      if (canMerge(child, referenced)) out.push(child);
    } else if (child.visible && child.type === 'Group') {
      collectScope(child, referenced, out);
    }
  }
}

// userData.bakeColor を付けた単色の素材は、色を頂点に書き込み、色の違う物どうしも1つにまとめる。
// 後から色を変えない MeshLambertMaterial（color 以外は既定のまま）だけに付ける
const bakedMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
const canBake = (mesh) =>
  mesh.material.userData.bakeColor === true &&
  !Object.hasOwn(mesh.material, 'onBeforeCompile') &&
  !mesh.geometry.attributes.color;
function bakeColor(geometry, { r, g, b }) {
  const { count } = geometry.attributes.position;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

export function mergeScope(scope, referenced) {
  const meshes = [];
  collectScope(scope, referenced, meshes);
  const buckets = new Map();
  for (const mesh of meshes) {
    const key = `${(canBake(mesh) ? bakedMaterial : mesh.material).uuid}|${mesh.castShadow}|${mesh.receiveShadow}|${geometryKey(mesh.geometry)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(mesh);
  }
  scope.updateMatrixWorld(true);
  const toScope = new THREE.Matrix4().copy(scope.matrixWorld).invert();
  const local = new THREE.Matrix4();
  let merged = 0;
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const baked = canBake(list[0]);
    const geometry = mergeGeometries(
      list.map((mesh) => {
        // clone() は元の形（BoxGeometry など）を作り直してから写すため、BufferGeometry へ直接写す
        const g = new THREE.BufferGeometry().copy(mesh.geometry);
        g.clearGroups();
        if (baked) bakeColor(g, mesh.material.color);
        return g.applyMatrix4(local.multiplyMatrices(toScope, mesh.matrixWorld));
      }),
      false
    );
    if (!geometry) continue;
    const batch = new THREE.Mesh(geometry, baked ? bakedMaterial : list[0].material);
    batch.castShadow = list[0].castShadow;
    batch.receiveShadow = list[0].receiveShadow;
    batch.matrixAutoUpdate = false;
    batch.userData.staticBatch = true;
    for (const mesh of list) mesh.removeFromParent();
    scope.add(batch);
    batch.updateMatrixWorld(true);
    merged += list.length;
  }
  return merged;
}

// まとめたメッシュの数を返す
export function mergeStaticMeshes(roots, referenced) {
  // 参照されているグループと、自分で動くグループは、それぞれ独立した境界になる
  const scopes = new Set(roots);
  for (const root of roots)
    root.traverse((obj) => {
      if (!obj.isMesh && (referenced.has(obj) || obj.matrixAutoUpdate)) scopes.add(obj);
    });
  let merged = 0;
  for (const scope of scopes) merged += mergeScope(scope, referenced);
  return merged;
}
