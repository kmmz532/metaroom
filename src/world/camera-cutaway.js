import * as THREE from 'three';
import { BATCHED_LAYER } from '../mesh-ray.js';

const TARGET_HEIGHT = 0.72;
const LOWER_HEIGHT = 0.32;

function segmentEntry(from, to, bounds) {
  let low = 0, high = 1;
  for (const axis of ['x', 'y', 'z']) {
    const delta = to[axis] - from[axis];
    const min = bounds.min[axis], max = bounds.max[axis];
    if (Math.abs(delta) < 1e-8) {
      if (from[axis] < min || from[axis] > max) return null;
      continue;
    }
    const a = (min - from[axis]) / delta;
    const b = (max - from[axis]) / delta;
    low = Math.max(low, Math.min(a, b));
    high = Math.min(high, Math.max(a, b));
    if (low > high) return null;
  }
  return high >= 0 && low <= 1 ? Math.max(0, low) : null;
}

function readBounds(bounds) {
  if (bounds?.min && bounds?.max) return bounds;
  if (![bounds?.minX, bounds?.maxX, bounds?.minZ, bounds?.maxZ].every(Number.isFinite)) return null;
  return {
    min: { x: bounds.minX, y: bounds.minY ?? 0, z: bounds.minZ },
    max: { x: bounds.maxX, y: bounds.maxY ?? bounds.topY ?? Infinity, z: bounds.maxZ }
  };
}

function worldPosition(value, target) {
  if (value?.getWorldPosition) {
    value.updateWorldMatrix?.(true, false);
    return value.getWorldPosition(target);
  }
  if (value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z))
    return target.set(value.x, value.y, value.z);
  return null;
}

// 指定のない部屋で隠す、壁と天井の条件（m）
const WALL = { thickness: 0.6, height: 1.5, width: 0.5 };
const CEILING_AREA = 2;
const RESCAN_MS = 2000; // 後から置かれた壁を探し直す間隔

// root の中の、箱と平面でできた薄い物と、大きさを userData.panel に書いた物（addWall の壁、部品を組み合わせた扉の板）。
// userData.panel を付けた Group は、中の部品をまとめて1枚の面として扱う
function findPanels(root) {
  const found = [];
  const add = (object, { width, height, depth = 0 }, meshes, bounds) => {
    const size = [width, height, depth];
    const sides = [...size].sort((a, b) => a - b);
    if (sides[0] <= WALL.thickness && sides[1] >= WALL.width && sides[2] >= WALL.height)
      found.push({ object, meshes, bounds, thin: size.indexOf(sides[0]) });
  };
  (function walk(object) {
    if (!object.visible) return;
    if (object.isMesh && !object.isInstancedMesh && (object.userData.panel || ['BoxGeometry', 'PlaneGeometry'].includes(object.geometry?.type))) {
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      // 作った後に頂点を動かした物（起伏のある地面など）もあるため、実際の大きさで見分ける
      const { x: width, y: height, z: depth } = object.geometry.boundingBox.getSize(new THREE.Vector3());
      add(object, object.userData.panel ?? { width, height, depth }, [object], object.geometry.boundingBox);
    } else if (object.userData.panel) {
      const { width, height, depth = 0 } = object.userData.panel;
      const meshes = [];
      object.traverse((part) => { if (part.isMesh) meshes.push(part); });
      add(object, object.userData.panel, meshes, new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(width, height, depth)));
      return;
    }
    object.children.forEach(walk);
  })(root);
  return found;
}

// root の中の、カメラとの間に入ると隠す壁と天井のメッシュ
export const panelMeshes = (root) => findPanels(root).flatMap(({ meshes }) => meshes);

// 面の向きで、壁と天井を見分ける。thin: 厚みの軸
function isWallOrCeiling({ min, max }, matrix, thin, headY) {
  const [x, y, z] = [max.x - min.x, max.y - min.y, max.z - min.z];
  if (y <= WALL.thickness) return min.y >= headY && x * z >= CEILING_AREA;
  const axis = matrix.elements.slice(thin * 4, thin * 4 + 3);
  return Math.abs(axis[1]) < 0.1 * Math.hypot(...axis) && y >= WALL.height;
}

/**
 * Hides walls and ceilings between the third-person camera and the avatar.
 *
 * Without a definition, thin upright boxes/planes and overhead slabs are found automatically.
 * cameraCutaway: false turns this off. To keep a low section or to group a wall with its
 * decorations, define the parts:
 * cameraCutaway: {
 *   parts: [{ object: wallGroup, lower?: shortWallGroup, bounds: { min, max } }],
 *   roof?: { object: roofGroup, cameraHeight: 2.7 }
 * }
 */
export function createRoomCameraCutaway() {
  let activeConfig = null;
  const originals = new Map();
  const cutLayers = new Map(); // 自動で隠した物 → 元の layers.mask
  let panels = [];
  let panelRoot = null;
  let scannedAt = 0;
  const panelBounds = new THREE.Box3();
  const inverse = new THREE.Matrix4();
  const localCamera = new THREE.Vector3();
  const localPoint = new THREE.Vector3();
  const cameraPosition = new THREE.Vector3();

  function setVisible(object, visible, allowReveal = false) {
    if (!object) return;
    if (!originals.has(object)) originals.set(object, object.visible);
    object.visible = allowReveal ? visible : originals.get(object) && visible;
  }

  // 表示の切り替え（visible）は部屋や扉も行うため、layers で隠す
  function reveal(object) {
    object.layers.mask = cutLayers.get(object);
    cutLayers.delete(object);
  }

  function cutAutomatically(root, points, headY) {
    const now = performance.now();
    if (root !== panelRoot || now - scannedAt > RESCAN_MS) {
      panels = findPanels(root);
      panelRoot = root;
      scannedAt = now;
      const kept = new Set(panels.flatMap(({ meshes }) => meshes));
      for (const mesh of [...cutLayers.keys()]) if (!kept.has(mesh)) reveal(mesh);
    }
    for (const { object, meshes, bounds, thin } of panels) {
      panelBounds.copy(bounds).applyMatrix4(object.matrixWorld);
      const cut = isWallOrCeiling(panelBounds, object.matrixWorld, thin, headY) && crosses(object, bounds, points);
      for (const mesh of meshes) {
        // ほかの仕組み（live-batch.js）が隠している物は変えない
        if (cut === cutLayers.has(mesh) || (cut && mesh.layers.isEnabled(BATCHED_LAYER))) continue;
        if (!cut) { reveal(mesh); continue; }
        cutLayers.set(mesh, mesh.layers.mask);
        mesh.layers.mask = 0;
      }
    }
  }

  // 斜めを向いた面も正しく調べるため、面の向きに合わせた座標で比べる
  function crosses(object, bounds, points) {
    if (Math.abs(object.matrixWorld.determinant()) < 1e-9) return false;
    inverse.copy(object.matrixWorld).invert();
    localCamera.copy(cameraPosition).applyMatrix4(inverse);
    return points.some((point) => {
      const entry = segmentEntry(localCamera, localPoint.copy(point).applyMatrix4(inverse), bounds);
      return entry !== null && entry < 0.995;
    });
  }

  const isBetween = (bounds, points) => points.some((point) => {
    const entry = segmentEntry(cameraPosition, point, bounds);
    return entry !== null && entry < 0.995;
  });

  function reset() {
    for (const [object, visible] of originals) object.visible = visible;
    originals.clear();
    for (const object of cutLayers.keys()) reveal(object);
    panels = [];
    panelRoot = null;
    activeConfig = null;
  }

  function update(room, camera, actor, height, enabled, scene = null) {
    const config = room?.cameraCutaway;
    const root = room?.group ?? scene;
    if (config === false || (!config && !root) || !enabled || room?.group?.visible === false || !worldPosition(camera, cameraPosition) ||
        !actor || ![actor.x, actor.y, actor.z, height].every(Number.isFinite)) {
      reset();
      return false;
    }
    if (config !== activeConfig) {
      reset();
      activeConfig = config;
    }

    const target = { x: actor.x, y: actor.y + height * TARGET_HEIGHT, z: actor.z };
    const lower = { x: actor.x, y: actor.y + height * LOWER_HEIGHT, z: actor.z };
    const dx = cameraPosition.x - actor.x, dz = cameraPosition.z - actor.z;
    const length = Math.hypot(dx, dz) || 1;
    const shoulder = Math.min(0.22, height * 0.16);
    const left = { ...target, x: target.x - dz / length * shoulder, z: target.z + dx / length * shoulder };
    const right = { ...target, x: target.x + dz / length * shoulder, z: target.z - dx / length * shoulder };

    const points = [target, lower, left, right];
    if (!config) {
      cutAutomatically(root, points, actor.y + height);
      return true;
    }
    for (const part of config.parts ?? []) {
      const bounds = readBounds(part.bounds);
      if (!bounds || !part.object) continue;
      const cut = isBetween(bounds, points);
      setVisible(part.object, !cut);
      if (part.lower) setVisible(part.lower, cut, true);
    }

    if (config.roof?.object) {
      setVisible(config.roof.object, cameraPosition.y <= (config.roof.cameraHeight ?? Infinity));
    }
    return true;
  }

  return { update, reset };
}

export { segmentEntry as cameraCutawaySegmentEntry };
