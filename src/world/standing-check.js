// 床との位置関係の間違いを探す。
//   findSunken(scene): 半分が床に埋まった物。箱と円柱の位置は中心のため、床の高さを指定すると半分埋まる
//   findBlockedDoors(scene, colliders): 前後を物にふさがれて、歩いて通れない扉
//   findMisfitDoors(scene): 壁の開口部と位置か大きさが合わない扉
//   findCoveredOpenings(scene): 扉以外の物に覆われて、見えない出入口
import * as THREE from 'three';
import { createMeshRay } from '../mesh-ray.js';
import { colliderTop, coversXZ, overlapsBoxXZ } from '../physics/collision.js';
import { partLabel } from './part-label.js';

const round = (value) => +value.toFixed(3);
const FLOOR_SIZE = 2; // 幅と奥行きがこれ以上の上面を、床とみなす（m）
const LEVEL = 0.01; // 中心が床の高さと一致しているとみなす差（m）
const MIN_HEIGHT = 0.3; // これより低い物は調べない（m）

export function findSunken(scene, { skip } = {}) {
  scene.updateMatrixWorld(true);
  const items = [];
  (function walk(object) {
    if (!object.visible || object === skip || object.userData.floating || object.object?.following || object.type.includes('Helper')) return;
    const { geometry, material } = object;
    if (object.isMesh && !object.isInstancedMesh && !object.isSkinnedMesh && ['BoxGeometry', 'CylinderGeometry'].includes(geometry?.type) &&
      [material].flat().every((each) => each && each.visible !== false && !(each.transparent && each.opacity < 0.05))) {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const box = geometry.boundingBox.clone().applyMatrix4(object.matrixWorld);
      items.push({ object, box, wide: box.max.x - box.min.x >= FLOOR_SIZE && box.max.z - box.min.z >= FLOOR_SIZE });
    }
    object.children.forEach(walk);
  })(scene);
  const floors = items.filter(({ wide }) => wide);
  return items.filter(({ box: { min, max }, wide }) => {
    const [x, y, z] = [(min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2];
    return !wide && max.y - min.y >= MIN_HEIGHT && floors.some(({ box }) => Math.abs(box.max.y - y) <= LEVEL &&
      x > box.min.x && x < box.max.x && z > box.min.z && z < box.max.z);
  }).map(({ object, box }) => ({
    kind: 'sunk', at: box.getCenter(new THREE.Vector3()).toArray().map(round), size: round((box.max.y - box.min.y) / 2), what: [partLabel(object)]
  }));
}

const BODY = { radius: 0.25, height: 1.7 };
const STEP = 0.12; // 歩いて上れる段の高さ（m）
const GRID = 0.1;
const REACH = 1.2; // 扉からこの距離まで離れられるかを調べる（m）
const SIDE = 1.5; // 扉の幅より外側へ回り込める範囲（m）

// 見えている物のうち、条件に合う物
function visibleObjects(scene, skip, test) {
  scene.updateMatrixWorld(true);
  const found = [];
  (function walk(object) {
    if (!object.visible || object === skip) return;
    if (test(object)) found.push(object);
    object.children.forEach(walk);
  })(scene);
  return found;
}

// 扉の見た目は userData.passage = { width, height } を持つ（原点は開口部の床の中央、正面は +Z）
export function findBlockedDoors(scene, colliders, { skip } = {}) {
  const doors = visibleObjects(scene, skip, ({ userData }) => userData.passage);
  const solid = colliders.filter(({ mode }) => mode !== 'soft' && mode !== 'none');
  return doors.flatMap((door) => {
    const { width } = door.userData.passage;
    const centre = door.getWorldPosition(new THREE.Vector3());
    // 閉じた扉そのものの当たり判定は除く
    const near = solid.filter((c) => Math.hypot((c.minX + c.maxX) / 2 - centre.x, (c.minZ + c.maxZ) / 2 - centre.z) > 0.05 &&
      Math.max(c.minX - centre.x, centre.x - c.maxX, c.minZ - centre.z, centre.z - c.maxZ) < width / 2 + SIDE + REACH);
    const at = new THREE.Vector3();
    // 段を上り下りしながら立てる高さ。立てなければ null
    const stand = (x, z, from) => {
      door.localToWorld(at.set(x, 0, z));
      let y = Math.min(from, centre.y);
      for (const c of near) if (c.topY !== undefined && c.topY <= from + STEP + 1e-6 && c.topY > y && coversXZ(at, c)) y = c.topY;
      const blocked = near.some((c) => (c.minY ?? -Infinity) < y + BODY.height && colliderTop(c) > y + (c.topY === undefined ? 0 : STEP) + 1e-6 && overlapsBoxXZ(at, c, BODY.radius));
      return blocked ? null : y;
    };
    const across = Math.round((width / 2 + SIDE) / GRID), along = Math.round(REACH / GRID);
    // 開口部から歩いて届く範囲を広げ、手前と奥の両方へ抜けられるかを調べる
    const reached = new Map();
    const queue = [];
    const visit = (i, k, from) => {
      if (Math.abs(i) > across || Math.abs(k) > along || reached.has(`${i},${k}`)) return;
      const y = stand(i * GRID, k * GRID, from);
      if (y === null) return;
      reached.set(`${i},${k}`, y);
      queue.push([i, k, y]);
    };
    for (let i = -Math.floor(width / 2 / GRID); i <= width / 2 / GRID; i++) visit(i, 0, centre.y);
    const open = { 1: false, [-1]: false };
    while (queue.length && !(open[1] && open[-1])) {
      const [i, k, y] = queue.pop();
      if (Math.abs(k) === along) open[Math.sign(k)] = true;
      for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) visit(i + di, k + dk, y);
    }
    if (open[1] && open[-1]) return [];
    return [{ kind: 'door', at: centre.toArray().map(round), size: width, what: [door.name || '扉'] }];
  });
}

const FIT = 0.015; // 開口部と扉の端の差の許容（m）

// 壁は userData.panel と、床に接する出入口を含む userData.openings（left・right は壁の左端からの距離）を持つ
export function findMisfitDoors(scene, { skip } = {}) {
  const doors = visibleObjects(scene, skip, ({ userData }) => userData.passage?.height);
  const walls = visibleObjects(scene, skip, ({ userData }) => userData.openings?.length);
  const [centre, edge] = [new THREE.Vector3(), new THREE.Vector3()];
  return doors.flatMap((door) => {
    const { width, height } = door.userData.passage;
    let best = null;
    for (const wall of walls) {
      const { panel, openings } = wall.userData;
      wall.worldToLocal(door.getWorldPosition(centre));
      wall.worldToLocal(door.localToWorld(edge.set(width / 2, 0, 0)));
      if (Math.abs(centre.z) > panel.depth / 2 + 0.05 || Math.abs(edge.z - centre.z) > 0.05) continue; // 別の壁か、壁と平行でない
      const [left, right] = [centre.x - width / 2, centre.x + width / 2].map((x) => x + panel.width / 2);
      for (const opening of openings) {
        const shared = Math.min(right, opening.right) - Math.max(left, opening.left);
        if (opening.bottom > 0 || shared <= 0 || shared <= (best?.shared ?? 0)) continue;
        best = { shared, gap: Math.max(Math.abs(left - opening.left), Math.abs(right - opening.right), Math.abs(centre.y + height - opening.top)) };
      }
    }
    if (!best || best.gap <= FIT) return [];
    return [{ kind: 'fit', at: door.getWorldPosition(new THREE.Vector3()).toArray().map(round), size: round(best.gap), what: [door.name || '扉'] }];
  });
}

const COVER = 1; // 壁の中央からこの距離までに立って見る（m）

export function findCoveredOpenings(scene, { skip } = {}) {
  const walls = visibleObjects(scene, skip, ({ userData }) => userData.openings?.length);
  if (!walls.length) return [];
  const isDoor = (object) => object && (object.userData.passage || isDoor(object.parent));
  const solid = visibleObjects(scene, skip, (object) => object.isMesh && !object.isSkinnedMesh && object.layers.mask !== 0 &&
    [object.material].flat().every((each) => each && each.visible !== false && !(each.transparent && each.opacity < 0.6)) && !isDoor(object));
  const ray = createMeshRay();
  const [from, to] = [new THREE.Vector3(), new THREE.Vector3()];
  return walls.flatMap((wall) => {
    const others = solid.filter((object) => object !== wall);
    const { panel, openings } = wall.userData;
    return openings.filter(({ bottom }) => bottom === 0).flatMap(({ left, right, top }) => {
      const x = (share) => left + (right - left) * share - panel.width / 2;
      const spots = [0.2, 0.5, 0.8].flatMap((share) => [0.4, 0.75].map((high) => [x(share), Math.min(top, 2) * high]));
      for (const side of [1, -1]) {
        const blockers = [];
        for (const [across, high] of spots) {
          wall.localToWorld(from.set(across, high, side * COVER));
          wall.localToWorld(to.set(across, high, -side * COVER));
          ray.far = from.distanceTo(to);
          ray.set(from, to.sub(from).normalize());
          const [hit] = ray.intersectObjects(others, false);
          if (!hit) break;
          blockers.push(partLabel(hit.object));
        }
        if (blockers.length < spots.length) continue;
        return [{ kind: 'cover', at: wall.localToWorld(from.set(x(0.5), 0, 0)).toArray().map(round), size: round(right - left), what: [...new Set(blockers)].slice(0, 2) }];
      }
      return [];
    });
  });
}
