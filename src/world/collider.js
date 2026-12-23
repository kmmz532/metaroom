// メッシュ／オブジェクトの見た目から、player:colliders 用の当たり判定の箱を作る。
//
//   const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
//   box.position.set(0, 0.5, -3);
//   app.scene.add(box);
//   app.hooks.filter('player:colliders', (list) => [...list, colliderFromObject(box)]);
//
// 箱はワールド座標の軸平行な範囲（AABB）。回転した物は、その外接範囲になる。
// topY は箱の上面の高さで、その上に乗れる。乗れない壁にしたい場合は
// { top: false } を渡すと topY を付けない（上に限りがない壁になる）。
// 余白が要る場合は { margin: 0.05 } で水平方向に広げる。
// 物を動かした後は作り直すこと（返る箱はその時点の写し）。
import * as THREE from 'three';

export function colliderFromObject(object, { top = true, margin = 0 } = {}) {
  if (!object || typeof object.updateWorldMatrix !== 'function')
    throw new Error('colliderFromObject: a THREE.Object3D (mesh or group) is required');
  if (!(margin >= 0) || !Number.isFinite(margin))
    throw new Error(`colliderFromObject: margin must be a non-negative number, got ${margin}`);
  object.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty() || ![box.min.x, box.max.x, box.min.z, box.max.z].every(Number.isFinite))
    throw new Error('colliderFromObject: object has no measurable geometry');
  const collider = {
    minX: box.min.x - margin,
    maxX: box.max.x + margin,
    minZ: box.min.z - margin,
    maxZ: box.max.z + margin
  };
  if (top) collider.topY = box.max.y;
  if (Number.isFinite(box.min.y) && box.min.y > 0) collider.minY = box.min.y;
  return collider;
}
