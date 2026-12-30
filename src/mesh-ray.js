// 部屋の部品を調べる光線。まとめ描き（live-batch.js）で描画を止めている部品にも、元の部品として当たる。
// 普通の THREE.Raycaster でも、まとめた物を通じて元の部品に当たる。ただし、部屋の一部だけを調べる場合は見つからないことがある
import * as THREE from 'three';

// まとめた元のメッシュを移す layer。カメラには写らない
export const BATCHED_LAYER = 31;

export function createMeshRay(origin, direction, near, far) {
  const ray = new THREE.Raycaster(origin, direction, near, far);
  ray.layers.enable(BATCHED_LAYER);
  return ray;
}
