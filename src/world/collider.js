// メッシュ／オブジェクトの見た目から、player:colliders 用の当たり判定を作る。
//
//   const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
//   box.position.set(0, 0.5, -3);
//   app.scene.add(box);
//   app.hooks.filter('player:colliders', (list) => [...list, colliderFromObject(box)]);
//
// 底面の形は、真上から見た外形に合わせて選ばれる（ワールド座標）。
//   軸に沿った箱         → 箱
//   円柱・球             → 円（round）
//   回転した箱・三角柱など → 凸多角形（polygon）
// 高さ方向は、どの形も下端から上端までまっすぐ立った柱として扱う。
// 凹んだ形は、へこみを埋めた外形になる。
//
// topY は上面の高さで、その上に乗れる。乗れない壁にしたい場合は
// { top: false } を渡すと topY を付けない（上に限りがない壁になる）。
// 余白が要る場合は { margin: 0.05 } で水平方向に広げる。
//
// 動く物（足場・扉など）は { follow: true } で追従する判定になる。
// 移動・回転・拡縮したときだけ計算し直すので、作り直しは要らない。
// 形そのもの（子の配置・ジオメトリ）が変わる場合は作り直すこと。
import * as THREE from 'three';
import { footprintOf, outerVertices, verticesOf } from './footprint.js';

// 傾いても外形が崩れないよう、15度ごとの仰角で外側の頂点を残す
const TILTS = [-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75];

export function colliderFromObject(object, { top = true, margin = 0, follow = false } = {}) {
  if (!object || typeof object.updateWorldMatrix !== 'function')
    throw new Error('colliderFromObject: a THREE.Object3D (mesh or group) is required');
  if (!(margin >= 0) || !Number.isFinite(margin))
    throw new Error(`colliderFromObject: margin must be a non-negative number, got ${margin}`);
  const measure = (points) => {
    const measured = footprintOf(points, margin);
    if (!measured) throw new Error('colliderFromObject: object has no measurable geometry');
    const collider = measured.shape;
    if (top) collider.topY = measured.top;
    // 床から浮いた物は、下を通れる
    collider.minY = measured.bottom; // 高さ0より下の床の上でも、天井の下を通れるようにする
    return collider;
  };
  if (!follow) return measure(outerVertices(verticesOf(object)));

  object.updateWorldMatrix(true, false);
  const local = outerVertices(verticesOf(object, object.matrixWorld.clone().invert()), TILTS);
  return followingShape(object, local, measure, ['minY', ...(top ? ['topY'] : [])]);
}

// object と一緒に動く判定。local は object のローカル座標の頂点、measure はワールド座標の頂点から形を求める関数
export function followingShape(object, local, measure, extra = []) {
  const measuredAt = new THREE.Matrix4();
  const point = new THREE.Vector3();
  let latest = null;
  const current = () => {
    object.updateWorldMatrix(true, false);
    if (latest && measuredAt.equals(object.matrixWorld)) return latest;
    const points = [];
    for (let i = 0; i < local.length; i += 3) {
      point.fromArray(local, i).applyMatrix4(object.matrixWorld);
      points.push(point.x, point.y, point.z);
    }
    measuredAt.copy(object.matrixWorld);
    return (latest = measure(points));
  };
  current();
  const collider = {};
  // 動く足場。上に立つ人は、この物と一緒に動く（player/ride.js）
  Object.defineProperty(collider, 'carries', { value: object });
  for (const key of ['minX', 'maxX', 'minZ', 'maxZ', 'round', 'polygon', ...extra])
    Object.defineProperty(collider, key, { enumerable: true, get: () => current()[key] });
  return collider;
}
