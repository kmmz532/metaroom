import * as THREE from 'three';
import { createMeshRay } from '../mesh-ray.js';
import { partLabel } from './part-label.js';
import { isSolidBox } from './solid-box.js';

// 描画中の物から、ちらつきの原因になる面の重なりと、物に遮られた看板を探す。
// [{ kind: 'face' | 'sign', at, size, what: [物, 物] }] を大きい順に返す。skip とその中は調べない。
// 面の重なりは、形を問わず三角形どうしで比べる。インスタンス描画と、動く物の途中の位置は対象外。
const FACE_GAP = 0.0015; // 面どうしがこれより近ければ重なりとみなす（m）
const MIN_TRIANGLE = 0.002; // これより小さい三角形は調べない（m²）
const MIN_AREA = 0.01; // これより小さい重なりは報告しない（m²）
const CELL = 2; // 面を分けて調べる升目の大きさ（m）

// madeAt は、作った行（scripts/check-overlaps.mjs の --sources だけが付ける）
const labelOf = partLabel;

const keyOf = (n, side = 1) => n.map((value) => side * Math.sign(value) * Math.round(Math.abs(value) * 50) + 0).join();

// 同じ平面にある三角形をまとめる。normal は面の向き、u・v は面の上の軸
function facesOf(object, planes) {
  const { geometry, material } = object;
  const { position, uv } = geometry.attributes;
  const count = geometry.index?.count ?? position.count;
  const vertex = (i) => geometry.index ? geometry.index.getX(i) : i;
  const corners = [0, 1, 2].map(() => new THREE.Vector3());
  const [ab, ac] = [new THREE.Vector3(), new THREE.Vector3()];
  const mirrored = object.matrixWorld.determinant() < 0;
  const start = Math.max(0, geometry.drawRange.start);
  const end = Math.min(count, start + geometry.drawRange.count);
  for (let i = start; i + 2 < end; i += 3) {
    const ids = [vertex(i), vertex(i + 1), vertex(i + 2)];
    corners.forEach((corner, k) => corner.fromBufferAttribute(position, ids[k]).applyMatrix4(object.matrixWorld));
    const normal = ab.subVectors(corners[1], corners[0]).cross(ac.subVectors(corners[2], corners[0]));
    const length = normal.length();
    if (!(length / 2 >= MIN_TRIANGLE)) continue;
    normal.divideScalar(mirrored ? -length : length);
    const uvs = uv && ids.map((id) => [uv.getX(id), uv.getY(id)]);
    const sides = material.side === THREE.DoubleSide ? [1, -1] : [material.side === THREE.BackSide ? -1 : 1];
    for (const side of sides) {
      const n = normal.toArray().map((v) => v * side);
      const axis = n.reduce((best, v, k) => (Math.abs(v) > Math.abs(n[best]) + 1e-6 ? k : best), 0);
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      const points = corners.map((corner) => [corner.getComponent(u), corner.getComponent(v)]);
      const face = {
        object, n, axis, u, v, points, uvs,
        d: n[0] * corners[0].x + n[1] * corners[0].y + n[2] * corners[0].z,
        min: [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1]))],
        max: [Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))]
      };
      const key = keyOf(n);
      if (!planes.has(key)) planes.set(key, []);
      planes.get(key).push(face);
    }
  }
}

const CONTACT = 0.002; // 向き合う面がこれより近ければ、密着しているとみなす（m）
const isInside = (point, [a, b, c]) => {
  const sides = [cross(a, b, point), cross(b, c, point), cross(c, a, point)];
  return sides.every((side) => side >= -1e-6) || sides.every((side) => side <= 1e-6);
};

const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

// 三角形どうしの重なり。{ area, center, min, max }、重ならなければ null
function overlapOf(a, b) {
  let shape = a.points;
  const turn = Math.sign(cross(...b.points));
  for (let i = 0; i < 3 && shape.length; i++) {
    const [from, to] = [b.points[i], b.points[(i + 1) % 3]];
    const clipped = [];
    shape.forEach((point, k) => {
      const next = shape[(k + 1) % shape.length];
      const [now, then] = [cross(from, to, point) * turn, cross(from, to, next) * turn];
      if (now >= 0) clipped.push(point);
      if (now * then < 0) clipped.push(point.map((value, j) => value + (next[j] - value) * now / (now - then)));
    });
    shape = clipped;
  }
  let [area, x, y] = [0, 0, 0];
  for (let i = 1; i + 1 < shape.length; i++) {
    const part = Math.abs(cross(shape[0], shape[i], shape[i + 1])) / 2;
    area += part;
    x += part * (shape[0][0] + shape[i][0] + shape[i + 1][0]) / 3;
    y += part * (shape[0][1] + shape[i][1] + shape[i + 1][1]) / 3;
  }
  if (area < 1e-6) return null;
  return {
    area: area / Math.abs(a.n[a.axis]), center: [x / area, y / area],
    min: [0, 1].map((k) => Math.min(...shape.map((p) => p[k]))), max: [0, 1].map((k) => Math.max(...shape.map((p) => p[k])))
  };
}

// 面の上の点の、模様の座標
function uvAt({ points: [a, b, c], uvs }, point) {
  const whole = cross(a, b, c);
  const [wa, wb, wc] = [cross(b, c, point) / whole, cross(c, a, point) / whole, cross(a, b, point) / whole];
  return [0, 1].map((k) => wa * uvs[0][k] + wb * uvs[1][k] + wc * uvs[2][k]);
}

// 重なっていても見た目が変わらない組み合わせ
function looksSame(a, b, point) {
  const [m, n] = [a.object.material, b.object.material];
  if (!m.map && !n.map) return m === n || (m.color?.getHex() === n.color?.getHex() && m.type === n.type);
  if (m !== n || !a.uvs || !b.uvs) return false;
  const other = uvAt(b, point);
  return uvAt(a, point).every((value, k) => Math.abs(value - other[k]) < 0.005);
}

const heightOn = ({ n, d, axis, u, v }, [x, y]) => (d - n[u] * x - n[v] * y) / n[axis];

// 面の重なりが、addWall の壁の開口部にかかっているか。かかっていれば、壁の中でも見える
function crossesOpening({ userData: { panel, openings }, matrixWorld }, { axis, u, v }, { min, max }, height) {
  if (!panel || !openings?.length) return false;
  const inverse = matrixWorld.clone().invert();
  const area = new THREE.Box3().setFromPoints([min, max].map((corner) => {
    const point = new THREE.Vector3().setComponent(axis, height).setComponent(u, corner[0]).setComponent(v, corner[1]);
    return point.applyMatrix4(inverse);
  }));
  const half = panel.width / 2;
  return openings.some(({ left, right, bottom, top }) =>
    area.max.x > left - half && area.min.x < right - half && area.max.y > bottom && area.min.y < top);
}

function faceOverlaps(meshes, boxes) {
  const planes = new Map();
  for (const object of meshes) facesOf(object, planes);
  const found = new Map();
  for (const faces of planes.values()) {
    if (faces[0].n[1] < -0.7) continue; // 下向きの面はほとんど見えない
    const opposite = planes.get(keyOf(faces[0].n, -1)) ?? [];
    const cells = new Map();
    faces.forEach((face, index) => {
      face.index = index;
      for (let x = Math.floor(face.min[0] / CELL); x <= Math.floor(face.max[0] / CELL); x++)
        for (let y = Math.floor(face.min[1] / CELL); y <= Math.floor(face.max[1] / CELL); y++) {
          const key = `${x},${y}`;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(face);
        }
    });
    const compared = new Set();
    for (const list of cells.values()) {
      list.sort((a, b) => a.d - b.d);
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length && list[j].d - list[i].d < FACE_GAP; j++) {
          const [a, b] = [list[i], list[j]];
          if (a.axis !== b.axis || a.max[0] <= b.min[0] || b.max[0] <= a.min[0] || a.max[1] <= b.min[1] || b.max[1] <= a.min[1]) continue;
          if (a.object.material.polygonOffset || b.object.material.polygonOffset) continue;
          const pair = a.index < b.index ? a.index * faces.length + b.index : b.index * faces.length + a.index;
          if (compared.has(pair)) continue;
          compared.add(pair);
          const overlap = overlapOf(a, b);
          if (!overlap || looksSame(a, b, overlap.center)) continue;
          const { axis, u, v, n } = a;
          const height = heightOn(a, overlap.center);
          if (Math.abs(height - heightOn(b, overlap.center)) > FACE_GAP) continue;
          // 別の物が密着して隠している面は見えない
          if (opposite.some((face) => Math.abs(face.d + a.d) < CONTACT && isInside(overlap.center, face.points))) continue;
          const front = height + Math.sign(n[axis]) * 0.004;
          if (boxes.some((box) => box.object !== a.object && box.object !== b.object &&
            box.min[axis] < front && box.max[axis] > front && [u, v].every((k, side) =>
            box.min[k] <= overlap.min[side] + 0.01 && box.max[k] >= overlap.max[side] - 0.01) && !crossesOpening(box.object, a, overlap, front))) continue;
          const ids = [a.object.id, b.object.id].sort((x, y) => x - y);
          const key = [...ids, axis, Math.round(a.d * 100)].join();
          const issue = found.get(key) ?? { size: 0, sum: [0, 0, 0], what: [labelOf(a.object), labelOf(b.object)] };
          issue.size += overlap.area;
          issue.sum[axis] += height * overlap.area;
          issue.sum[u] += overlap.center[0] * overlap.area;
          issue.sum[v] += overlap.center[1] * overlap.area;
          found.set(key, issue);
        }
    }
  }
  return [...found.values()].filter(({ size }) => size >= MIN_AREA)
    .map(({ size, sum, what }) => ({ kind: 'face', at: sum.map((value) => round(value / size)), size: round(size), what }));
}

const round = (value) => +value.toFixed(3);

export function findOverlaps(scene, { skip } = {}) {
  const SIGN_VIEW = 0.5; // 看板の正面のこの範囲にある物を調べる（m）
  const TWO_SIDED = 0.08; // 表と裏の面とみなす、面の中央どうしの距離（m）
  const SIGN_HIDDEN = 0.2; // 看板のこの割合を超えて隠れたら報告する
  scene.updateMatrixWorld(true);
  const items = [];
  const walls = []; // addWall の壁。開口部のほかは中が詰まっている
  const signs = [];
  const meshes = [];
  (function walk(object) {
    if (!object.visible || object.type.includes('Helper') || object === skip || object.userData.liveBatch) return;
    const { material, geometry } = object;
    if (object.isMesh && object.layers.mask !== 0 && !object.isSkinnedMesh && !object.isInstancedMesh && !object.isBatchedMesh && geometry?.attributes.position &&
      !Array.isArray(material) && material.visible !== false && !(material.transparent && material.opacity < 0.05)) {
      const e = object.matrixWorld.elements;
      const aligned = [0, 4, 8].every((i) => [e[i], e[i + 1], e[i + 2]].filter((v) => Math.abs(v) > 1e-4).length === 1);
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      // 頂点を動かして起伏を付けた地面は、平らな板として扱わない
      const { min: low, max: high } = geometry.boundingBox;
      const flat = geometry.type === 'PlaneGeometry' && Math.min(high.x - low.x, high.y - low.y, high.z - low.z) < 1e-3;
      const { min, max } = geometry.boundingBox.clone().applyMatrix4(object.matrixWorld);
      const item = { object, material, box: [...min.toArray(), ...max.toArray()], min: min.toArray(), max: max.toArray(), label: labelOf(object) };
      meshes.push(object);
      if (aligned && (flat || isSolidBox(geometry))) items.push(item);
      else if (aligned && object.userData.panel) walls.push(item);
      const { width, height } = geometry.parameters ?? {};
      // 模様を繰り返す面は、壁紙や床であり看板ではない
      if (flat && material.map && material.map.wrapS !== THREE.RepeatWrapping && width * height > 0.004 && width < 12) signs.push(item);
    }
    object.children.forEach(walk);
  })(scene);
  const found = faceOverlaps(meshes, [...items, ...walls].filter(({ material }) => !material.transparent));
  const [COLUMNS, ROWS] = [9, 5];
  const boxed = new Set(items.map(({ object }) => object));
  const curved = meshes.filter((object) => !boxed.has(object) && !(object.material.transparent && object.material.opacity < 0.6))
    .map((object) => ({ object, label: labelOf(object), bounds: object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld) }));
  const ray = createMeshRay();
  const judged = []; // { issue（隠れていなければ null）, center, face }
  for (const sign of signs) {
    // 水平に置いた紙のように、形そのものを回した看板もあるため、向きと位置は頂点から求める。
    // PlaneGeometry の頂点は、左上・右上・左下・右下の順に並ぶ
    const { attributes: { position }, parameters } = sign.object.geometry;
    const across = (parameters.widthSegments ?? 1) + 1;
    const corner = (i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(sign.object.matrixWorld);
    const topLeft = corner(0);
    const right = corner(across - 1).sub(topLeft), down = corner(position.count - across).sub(topLeft);
    const normal = down.clone().cross(right).normalize().toArray();
    const blockers = new Map();
    let hidden = 0;
    // 円柱など箱でない物は、看板の正面から光線を当てて調べる
    const face = new THREE.Vector3(...normal);
    const view = new THREE.Box3().setFromPoints([0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, SIGN_VIEW].map((z) =>
      topLeft.clone().addScaledVector(right, x).addScaledVector(down, y).addScaledVector(face, z)))));
    const near = curved.filter(({ object, bounds }) => object !== sign.object && bounds.intersectsBox(view));
    const curvedAt = (point) => {
      ray.set(new THREE.Vector3(...point).addScaledVector(face, SIGN_VIEW), face.clone().negate());
      ray.far = SIGN_VIEW - 0.0005;
      return near.find(({ object }) => ray.intersectObject(object, false).length);
    };
    for (let i = 0; i < COLUMNS; i++)
      for (let j = 0; j < ROWS; j++) {
        const point = topLeft.clone().addScaledVector(right, (i + 0.5) / COLUMNS).addScaledVector(down, (j + 0.5) / ROWS).toArray();
        const blocker = items.find((m) => {
          if (m === sign || (m.material.transparent && m.material.opacity < 0.6)) return false;
          let [near, far] = [0.0005, SIGN_VIEW];
          for (let k = 0; k < 3; k++) {
            if (Math.abs(normal[k]) < 1e-6) {
              if (point[k] < m.box[k] || point[k] > m.box[k + 3]) return false;
              continue;
            }
            const t = [(m.box[k] - point[k]) / normal[k], (m.box[k + 3] - point[k]) / normal[k]].sort((a, b) => a - b);
            near = Math.max(near, t[0]);
            far = Math.min(far, t[1]);
          }
          return near <= far;
        }) ?? (near.length ? curvedAt(point) : undefined);
        if (!blocker) continue;
        hidden++;
        blockers.set(blocker.label, (blockers.get(blocker.label) ?? 0) + 1);
      }
    const share = hidden / (COLUMNS * ROWS);
    const issue = share <= SIGN_HIDDEN ? null : {
      kind: 'sign', at: sign.object.getWorldPosition(new THREE.Vector3()).toArray().map(round), size: round(share),
      what: [sign.label, ...[...blockers].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([label]) => label)]
    };
    judged.push({ issue, face, center: topLeft.clone().addScaledVector(right, 0.5).addScaledVector(down, 0.5) });
  }
  // 表と裏に面のある札や本は、どちらか一方が見えていればよい
  for (const { issue, face, center } of judged)
    if (issue && !judged.some((other) => !other.issue && other.face.dot(face) < -0.99 && other.center.distanceTo(center) < TWO_SIDED)) found.push(issue);
  return found.sort((a, b) => b.size - a.size);
}

// 検査結果から、意図したもの { room, at, radius?, reason }（または at の代わりに min・max）を除く
const RADIUS = 0.3;

export function applyIgnores(room, found, ignores) {
  const here = ignores.filter((entry) => entry.room === room);
  for (const { at, min, max, reason } of here)
    if (!reason || !(at?.length === 3 || (min?.length === 3 && max?.length === 3)))
      throw new Error(`${room} の除外には at（または min と max）と reason が必要です`);
  const used = new Set();
  const issues = found.filter((issue) => {
    const entry = here.find(({ kind, at, radius = RADIUS, min, max }) => (!kind || kind === issue.kind) &&
      (at ? Math.hypot(...at.map((v, i) => v - issue.at[i])) <= radius : issue.at.every((v, i) => v >= min[i] && v <= max[i])));
    if (entry) used.add(entry);
    return !entry;
  });
  return { issues, ignored: found.length - issues.length, unused: here.filter((entry) => !used.has(entry)) };
}
