// 座面の前端までの距離を、実際の形から測る。座るときに、すねが座面に埋まらない位置へ腰を置くために使う
import * as THREE from 'three';
import { nearbyMeshes } from '../world/shape-probe.js';

const STEP = 0.03;
const GAP = STEP * 1.5; // すのこの隙間は、座面が続いているとみなす
const MAX_DEPTH = 0.75; // 座る位置から前へ調べる範囲（m）
const ABOVE = 0.1; // seatY からこの範囲の面を座面とみなす（クッションの厚みや丸みの分）
const BELOW = 0.14;
const DOWN = new THREE.Vector3(0, -1, 0);

// 座席 { x, wz, seatY, faceYaw } の中心から前端までの距離（m）。座面が見つからなければ undefined
export function measureSeatEdge(seat, actor) {
  let scene = actor;
  while (scene?.parent) scene = scene.parent;
  if (!scene?.traverseVisible || scene === actor) return undefined;
  const center = new THREE.Vector3(seat.x, seat.seatY, seat.wz);
  const meshes = nearbyMeshes(scene, center, MAX_DEPTH, actor);
  const ray = new THREE.Raycaster(new THREE.Vector3(), DOWN, 0, ABOVE + BELOW);
  let edge;
  for (let distance = 0; distance <= MAX_DEPTH; distance += STEP) {
    ray.ray.origin.set(
      seat.x + Math.sin(seat.faceYaw) * distance, seat.seatY + ABOVE, seat.wz + Math.cos(seat.faceYaw) * distance
    );
    if (ray.intersectObjects(meshes, false).length) edge = distance;
    else if (distance - (edge ?? 0) > GAP) break;
  }
  // 端が見つからないときは、座面ではなく同じ高さの広い台とみなす
  return edge === undefined || edge + STEP > MAX_DEPTH ? undefined : edge + STEP / 2;
}
