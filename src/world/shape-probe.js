// 物の形をレイで調べ、座面・座る向き・壁の表面を求める。座標や角度を手で指定する代わりに使う
//
//   seats.push(measureSeat(chair));            // { x, wz, seatY, faceYaw }
//   attachToWall(sign);                        // 近くの壁を探し、表面に沿わせる
//   attachToWall([a, b], { root, keepYaw: true }); // 向きは指定どおりとし、奥行きだけを合わせる
import * as THREE from 'three';
import { createMeshRay } from '../mesh-ray.js';
import { verticesOf } from './footprint.js';

const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
const MAX_SEAT_HEIGHT = 1.1; // 物の底から座面までの上限（m）。これより上の面は背もたれや屋根とみなす
const BACK_HEIGHTS = [0.14, 0.22, 0.32, 0.44, 0.56]; // 座面からこの高さに面があるかを、四方へ調べる
const BACK_REACH = 0.75;

// root の中の表示中のメッシュと、それを囲む球。アバターは除く。
// 組み立て中の部屋はまだ非表示のため、opened の物は非表示でも中を調べる
function listMeshes(root, opened) {
  const found = [];
  (function collect(object) {
    if (!object.visible && !opened.has(object)) return;
    if (object.isMesh && !object.isSkinnedMesh && object.geometry?.attributes?.position) {
      // 複製をまとめた物は、個々の位置を含めて囲む
      const owner = object.isInstancedMesh || object.isBatchedMesh ? object : object.geometry;
      if (!owner.boundingSphere) owner.computeBoundingSphere();
      found.push({ mesh: object, sphere: owner.boundingSphere.clone().applyMatrix4(object.matrixWorld) });
    }
    for (const child of object.children) collect(child);
  })(root);
  return found;
}

// root の中で、中心から radius 以内に掛かる表示中のメッシュ。skip とその中は除く
export function nearbyMeshes(root, center, radius, skip = null) {
  return listMeshes(root, new Set([root])).filter(({ mesh, sphere }) =>
    sphere.distanceToPoint(center) < radius && !isInside(mesh, skip)).map(({ mesh }) => mesh);
}

function isInside(object, parent) {
  for (let at = parent && object; at; at = at.parent) if (at === parent) return true;
  return false;
}

// 当たった面の、ワールド座標での法線
function normalOf(hit) {
  const matrix = hit.object.matrixWorld.clone();
  if (hit.instanceId !== undefined && hit.object.isInstancedMesh) {
    const instance = new THREE.Matrix4();
    hit.object.getMatrixAt(hit.instanceId, instance);
    matrix.multiply(instance);
  }
  return hit.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(matrix));
}

export function worldYaw(object) {
  const e = object.matrixWorld.elements;
  return Math.atan2(e[8], e[10]);
}

// 物の座面と座る向きを求める。x・z（ワールド座標）を省略すると物の位置を調べる。座面がなければ undefined
//   座面: その位置で最も高い上向きの面
//   向き: 背もたれや肘掛けのない側。複数あれば背もたれの反対側、背もたれがなければ物の正面（ローカルの +Z）
//   heightOnly: true なら座面の高さだけを調べ、{ x, wz, seatY } を返す（向きの調査は、高さの10倍以上の時間がかかる）
export function measureSeat(object, { x, z, heightOnly = false } = {}) {
  object.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(object);
  if (bounds.isEmpty()) return undefined;
  const at = new THREE.Vector3().setFromMatrixPosition(object.matrixWorld);
  if (x !== undefined) at.x = x;
  if (z !== undefined) at.z = z;
  const meshes = nearbyMeshes(object, bounds.getCenter(new THREE.Vector3()), Infinity);
  const ray = createMeshRay();
  const yaw = worldYaw(object);

  // すのこの隙間を避けるため、中心の周りも調べる
  let seatY = -Infinity;
  ray.far = Infinity;
  for (const [dx, dz] of [[0, 0], [0.07, 0], [-0.07, 0], [0, 0.07], [0, -0.07]]) {
    ray.ray.origin.set(at.x + dx, bounds.max.y + 0.01, at.z + dz);
    ray.ray.direction.copy(DOWN);
    for (const hit of ray.intersectObjects(meshes, false))
      if (hit.point.y > seatY && hit.point.y - bounds.min.y <= MAX_SEAT_HEIGHT && normalOf(hit).y > 0.5) seatY = hit.point.y;
  }
  if (seatY === -Infinity) return undefined;
  if (heightOnly) return { x: at.x, wz: at.z, seatY };

  // 物の前・右・後・左にある、背もたれや肘掛けの高さ
  ray.far = BACK_REACH;
  const walls = [0, 1, 2, 3].map((side) => {
    const angle = yaw + side * Math.PI / 2;
    ray.ray.direction.set(Math.sin(angle), 0, Math.cos(angle));
    return BACK_HEIGHTS.findLast((height) => [0, 0.1, -0.1].some((across) => {
      ray.ray.origin.set(at.x + Math.cos(angle) * across, seatY + height, at.z - Math.sin(angle) * across);
      return ray.intersectObjects(meshes, false).length > 0;
    })) ?? 0;
  });
  const lowest = Math.min(...walls);
  let front = 0;
  for (let side = 0; side < 4; side++)
    if (walls[side] === lowest && (walls[front] !== lowest || walls[(side + 2) % 4] > walls[(front + 2) % 4])) front = side;
  return { x: at.x, wz: at.z, seatY, faceYaw: yaw + front * Math.PI / 2 };
}

const WALL_REACH = 1; // 壁を探す距離（m）
const RELIEF = 0.15; // 壁から出た帯や枠のうち、この高さまでは避けて手前に置く

// 正面がローカルの +Z の物を、近くの壁の表面へ付ける。配列も渡せる。壁が見つからなかった物の配列を返す（動かさない）
//   root: 壁を探す範囲（既定はシーン全体）
//   keepYaw: true で向きを変えない。false では周囲を調べ、最も近い壁へ向きも合わせる
//   reach: 壁を探す距離（m）。gap: 表面からの隙間（m）
export function attachToWall(objects, { root, keepYaw = false, reach = WALL_REACH, gap = 0.004 } = {}) {
  const list = Array.isArray(objects) ? objects : [objects];
  const missed = [];
  const ray = createMeshRay();
  const listed = new Map(); // 探す範囲 → その中のメッシュ
  for (const object of list) {
    let top = root ?? object;
    if (!root) while (top.parent) top = top.parent;
    if (!listed.has(top)) {
      top.updateWorldMatrix(true, true);
      const opened = new Set([top]);
      for (const each of list) for (let parent = each.parent; parent; parent = parent.parent) opened.add(parent);
      listed.set(top, listMeshes(top, opened));
    }
    const vertices = verticesOf(object, object.matrixWorld.clone().invert());
    const box = new THREE.Box3().setFromArray(vertices.length ? vertices : [0, 0, 0]);
    const at = new THREE.Vector3().setFromMatrixPosition(object.matrixWorld);
    const scale = new THREE.Vector3().setFromMatrixScale(object.matrixWorld);
    const size = box.getSize(new THREE.Vector3()).multiply(scale);
    const half = size.length() / 2;
    const meshes = listed.get(top).filter(({ mesh, sphere }) =>
      sphere.distanceToPoint(at) < reach + half && !isInside(mesh, object)).map(({ mesh }) => mesh);

    // 正面 yaw の物の背後にある面。位置が壁の中にずれていても見つかるよう、手前から奥へ調べる。
    // offset は現在の位置から正面方向への、面までの距離
    const surfaceAt = (yaw, across, up) => {
      const facing = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      ray.ray.origin.copy(at).addScaledVector(facing, reach);
      ray.ray.origin.x += Math.cos(yaw) * across;
      ray.ray.origin.z -= Math.sin(yaw) * across;
      ray.ray.origin.y += up;
      ray.ray.direction.copy(facing).negate();
      ray.far = reach * 2;
      return ray.intersectObjects(meshes, false).map((hit) => ({ offset: reach - hit.distance, normal: normalOf(hit) }))
        .filter(({ normal }) => Math.abs(normal.y) < 0.3 && normal.dot(facing) > 0.7);
    };
    const nearest = (hits) => hits.reduce((best, hit) => (!best || Math.abs(hit.offset) < Math.abs(best.offset) ? hit : best), null);

    const yaw = worldYaw(object);
    let wall = null;
    const turns = keepYaw ? [0] : Array.from({ length: 16 }, (_, i) => i * Math.PI / 8);
    for (const turn of turns) {
      const hit = nearest(surfaceAt(yaw + turn, 0, 0));
      if (hit && (!wall || Math.abs(hit.offset) < Math.abs(wall.offset) - 1e-4)) wall = { ...hit, yaw: yaw + turn };
    }
    if (!wall) {
      missed.push(object);
      continue;
    }
    if (!keepYaw) {
      wall.yaw = Math.atan2(wall.normal.x, wall.normal.z);
      wall.offset = nearest(surfaceAt(wall.yaw, 0, 0))?.offset ?? wall.offset;
    }
    // 物の幅と高さの範囲にある帯や枠を避ける
    let offset = wall.offset;
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 4; j++) {
      const across = (box.min.x * scale.x) + size.x * (0.01 + 0.98 * i / 8);
      const up = (box.min.y * scale.y) + size.y * (0.01 + 0.98 * j / 4);
      for (const hit of surfaceAt(wall.yaw, across, up))
        if (hit.offset > offset && hit.offset <= wall.offset + RELIEF) offset = hit.offset;
    }
    const forward = offset + gap - box.min.z * scale.z;
    const target = at.clone().add(new THREE.Vector3(Math.sin(wall.yaw), 0, Math.cos(wall.yaw)).multiplyScalar(forward));
    object.position.copy(object.parent ? object.parent.worldToLocal(target) : target);
    if (!keepYaw) object.rotateOnWorldAxis(UP, wall.yaw - yaw);
    object.updateMatrixWorld(true);
  }
  return missed;
}

// 物を、真下にある床や台の上面に置く。配列も渡せる。面が見つからなかった物の配列を返す（動かさない）
//   root: 面を探す範囲（既定はシーン全体）
export function attachToFloor(objects, { root } = {}) {
  const missed = [];
  const ray = createMeshRay();
  for (const object of Array.isArray(objects) ? objects : [objects]) {
    let top = root ?? object;
    if (!root) while (top.parent) top = top.parent;
    top.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(object, true);
    const meshes = listMeshes(top, new Set([top])).map(({ mesh }) => mesh).filter((mesh) => !isInside(mesh, object));
    box.getCenter(ray.ray.origin);
    ray.ray.direction.copy(DOWN);
    const hit = box.isEmpty() ? null : ray.intersectObjects(meshes, false).find((each) => normalOf(each).y > 0.7);
    if (!hit) {
      missed.push(object);
      continue;
    }
    const target = new THREE.Vector3().setFromMatrixPosition(object.matrixWorld);
    target.y += hit.point.y - box.min.y;
    object.position.copy(object.parent ? object.parent.worldToLocal(target) : target);
    object.updateMatrixWorld(true);
  }
  return missed;
}
