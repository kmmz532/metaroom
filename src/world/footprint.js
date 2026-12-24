// 見た目の頂点から、当たり判定の底面の形（箱・円・凸多角形）を求める。
// 形の意味は src/physics/collision.js を参照。
import * as THREE from 'three';
import { convexHull, growPolygon, polygonArea } from '../physics/polygon.js';

const MANY_POINTS = 256;
const DIRECTIONS = 32;
const THIN = 0.002;
const THIN_MARGIN = 0.005;

// オブジェクトの頂点を [x, y, z, x, y, z, …] で返す。matrix を渡すと、その行列をさらに掛ける。
export function verticesOf(object, matrix = null) {
  object.updateWorldMatrix(true, true);
  const points = [];
  const relative = new THREE.Matrix4();
  const point = new THREE.Vector3();
  const push = () => { point.applyMatrix4(relative); points.push(point.x, point.y, point.z); };
  object.traverse((child) => {
    const position = child.geometry?.attributes?.position;
    if (!position) return;
    relative.copy(child.matrixWorld);
    if (matrix) relative.premultiply(matrix);
    // 複製をまとめた物は1つずつ調べず、全体を囲む箱の角で代表させる
    if (child.isInstancedMesh || child.isBatchedMesh) {
      child.computeBoundingBox();
      const { min, max } = child.boundingBox;
      if (child.boundingBox.isEmpty()) return;
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        point.set(x, y, z);
        push();
      }
      return;
    }
    for (let i = 0; i < position.count; i++) {
      if (child.isMesh) child.getVertexPosition(i, point);
      else point.fromBufferAttribute(position, i);
      push();
    }
  });
  return points;
}

// 頂点が多い物を、各方向で最も外側にある頂点だけに減らす。
// elevations は調べる仰角（度）。傾けて使う物は、上下に傾いた方向も調べる。
export function outerVertices(points, elevations = [0]) {
  if (points.length / 3 <= MANY_POINTS) return points;
  const directions = [[0, 1, 0], [0, -1, 0]];
  for (const degrees of elevations) {
    const up = Math.sin((degrees * Math.PI) / 180), flat = Math.cos((degrees * Math.PI) / 180);
    for (let i = 0; i < DIRECTIONS; i++) {
      const angle = (i / DIRECTIONS) * Math.PI * 2;
      directions.push([Math.cos(angle) * flat, up, Math.sin(angle) * flat]);
    }
  }
  const chosen = new Set();
  for (const [dx, dy, dz] of directions) {
    let best = -Infinity, at = 0;
    for (let i = 0; i < points.length; i += 3) {
      const reach = points[i] * dx + points[i + 1] * dy + points[i + 2] * dz;
      if (reach > best) { best = reach; at = i; }
    }
    chosen.add(at);
  }
  return [...chosen].flatMap((i) => [points[i], points[i + 1], points[i + 2]]);
}

// 頂点の並びから { shape, bottom, top } を求める。測れないときは null。
// shape は { minX, maxX, minZ, maxZ } に、必要なときだけ round か polygon が付く。
export function footprintOf(points, margin = 0) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, bottom = Infinity, top = -Infinity;
  const flat = [];
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i], y = points[i + 1], z = points[i + 2];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    bottom = Math.min(bottom, y); top = Math.max(top, y);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    flat.push([x, z]);
  }
  if (![minX, maxX, minZ, maxZ].every(Number.isFinite)) return null;
  const box = { minX: minX - margin, maxX: maxX + margin, minZ: minZ - margin, maxZ: maxZ + margin };
  const result = (shape) => ({ shape, bottom, top });
  const width = maxX - minX, depth = maxZ - minZ, extent = Math.max(width, depth);
  if (Math.min(width, depth) <= extent * 1e-6) return result(box);

  const hull = convexHull(flat, extent * 1e-4);
  const area = Math.abs(polygonArea(hull));
  if (area >= width * depth * 0.99) return result(box);

  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const radius = Math.max(...hull.map(([x, z]) => Math.hypot(x - cx, z - cz)));
  // 円に内接する正十六角形より円に近ければ、円とみなす
  if (area >= Math.PI * radius * radius * 0.97) {
    const r = radius + margin;
    return result({ minX: cx - r, maxX: cx + r, minZ: cz - r, maxZ: cz + r, round: true });
  }
  // 斜めに立てた板は厚みがなく、押し戻す向きと遮蔽が決まらないため、わずかに厚みを付ける
  const grow = Math.max(margin, area / extent < THIN ? THIN_MARGIN : 0);
  const polygon = grow > 0 ? growPolygon(hull, grow) : hull;
  const xs = polygon.map(([x]) => x), zs = polygon.map(([, z]) => z);
  return result({
    minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), polygon
  });
}
