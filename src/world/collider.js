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
//
// 動く物（足場・扉など）は { follow: true } で追従する箱になる。
// 共通の追従仕組み（attachment）で親オブジェクトの現在姿勢から
// 毎回計算されるので、動かしても作り直しは要らない。
// 形そのもの（子の配置・ジオメトリ）が変わる場合は作り直すこと。
import * as THREE from 'three';
import { createAttachment } from './attachment.js';

function checkObject(object) {
  if (!object || typeof object.updateWorldMatrix !== 'function')
    throw new Error('colliderFromObject: a THREE.Object3D (mesh or group) is required');
}

// オブジェクト自身の座標系での外接範囲。follow のとき、姿勢だけが
// 変わっても形はこの範囲のままとして扱う。
function localBox(object) {
  object.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(object.matrixWorld).invert();
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  const relative = new THREE.Matrix4();
  object.traverse((child) => {
    if (!child.geometry) return;
    if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
    if (!child.geometry.boundingBox) return;
    relative.multiplyMatrices(inverse, child.matrixWorld);
    part.copy(child.geometry.boundingBox).applyMatrix4(relative);
    box.union(part);
  });
  return box;
}

export function colliderFromObject(object, { top = true, margin = 0, follow = false } = {}) {
  checkObject(object);
  if (!(margin >= 0) || !Number.isFinite(margin))
    throw new Error(`colliderFromObject: margin must be a non-negative number, got ${margin}`);
  if (!follow) {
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

  const local = localBox(object);
  if (local.isEmpty() || ![local.min.x, local.max.x, local.min.z, local.max.z].every(Number.isFinite))
    throw new Error('colliderFromObject: object has no measurable geometry');
  const center = local.getCenter(new THREE.Vector3());
  const half = local.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const attachment = createAttachment({
    parent: object,
    local: { x: center.x, y: center.y, z: center.z }
  });
  // 現在の姿勢でのワールドAABB。向き（yaw）で水平の広がりが変わる。
  const current = () => {
    const pose = attachment.pose();
    const scale = object.getWorldScale(new THREE.Vector3());
    const hx = half.x * Math.abs(scale.x);
    const hz = half.z * Math.abs(scale.z);
    const cos = Math.abs(Math.cos(pose.yaw));
    const sin = Math.abs(Math.sin(pose.yaw));
    const ex = cos * hx + sin * hz + margin;
    const ez = sin * hx + cos * hz + margin;
    const topOffset = (local.max.y - center.y) * Math.abs(scale.y);
    const bottomOffset = (local.min.y - center.y) * Math.abs(scale.y);
    return {
      minX: pose.x - ex,
      maxX: pose.x + ex,
      minZ: pose.z - ez,
      maxZ: pose.z + ez,
      topY: pose.y + topOffset,
      minY: pose.y + bottomOffset
    };
  };
  const fields = {
    minX: () => current().minX,
    maxX: () => current().maxX,
    minZ: () => current().minZ,
    maxZ: () => current().maxZ
  };
  if (top) fields.topY = () => current().topY;
  // 下端が床より上にあるときだけ minY を出す（静止版と同じ読み方）。
  fields.minY = () => {
    const { minY } = current();
    return minY > 0 ? minY : undefined;
  };
  return attachment.bind({}, fields);
}
