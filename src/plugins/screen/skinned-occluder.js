// 骨で動くメッシュ（アバター）が光線を遮るかを、骨ごとの箱で調べる。
// 三角形で調べると、光線1本ごとに全頂点の変形を計算するため、アバター1体でも数百msかかる。
import * as THREE from 'three';

const cache = new WeakMap(); // geometry → { inverses, boxes }
const point = new THREE.Vector3();
const hit = new THREE.Vector3();
const localRay = new THREE.Ray();

// 各頂点を、最も強く従う骨に割り当て、骨の座標での範囲を求める
function boneBoxes(mesh) {
  const { geometry, bindMatrix, skeleton: { boneInverses } } = mesh;
  const known = cache.get(geometry);
  if (known?.inverses === boneInverses) return known.boxes;
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const toBone = boneInverses.map((inverse) => new THREE.Matrix4().multiplyMatrices(inverse, bindMatrix));
  const boxes = [];
  for (let i = 0; i < position.count; i++) {
    let strongest = 0;
    for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, strongest)) strongest = j;
    const bone = skinIndex.getComponent(i, strongest);
    if (!toBone[bone]) continue;
    boxes[bone] ??= new THREE.Box3();
    boxes[bone].expandByPoint(point.fromBufferAttribute(position, i).applyMatrix4(toBone[bone]));
  }
  cache.set(geometry, { inverses: boneInverses, boxes });
  return boxes;
}

export const isSkinnedOccluder = (mesh) => Boolean(mesh.isSkinnedMesh && mesh.skeleton && mesh.geometry?.attributes.skinIndex);

// 今の姿勢で光線を調べる関数 (ray, far) => 遮るか を返す。骨の行列は更新済みとする
export function createSkinnedOccluder(meshes) {
  const parts = meshes.flatMap((mesh) => {
    const toWorld = new THREE.Matrix4();
    // AttachedBindMode では、メッシュ自身の行列が打ち消し合う
    if (mesh.bindMode === THREE.DetachedBindMode) toWorld.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
    return boneBoxes(mesh).map((box, bone) => {
      const matrix = new THREE.Matrix4().multiplyMatrices(toWorld, mesh.skeleton.bones[bone].matrixWorld);
      return { box, matrix, inverse: matrix.clone().invert() };
    }).filter(Boolean);
  });
  return (ray, far) => parts.some(({ box, matrix, inverse }) =>
    localRay.copy(ray).applyMatrix4(inverse).intersectBox(box, hit) !== null &&
    hit.applyMatrix4(matrix).distanceTo(ray.origin) < far);
}
