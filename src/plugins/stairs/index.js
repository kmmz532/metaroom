import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 階段プラグイン。段高は歩いて上れる上限（12cm）以下に自動で刻む。
//   const stairs = host.plugins.get('stairs');
//   const s = stairs.addStairs(roomGroup, { height: 2.8, width: 1, position: [3.4, 0, 3.4] });
//   const l = stairs.addLStairs(roomGroup, { height: 2.8, steps: 26, lowerSteps: 6, width: 1.2 });
//   colliders.push(...s.colliders, ...l.colliders);
// 直線階段の position は最下段の手前端の中心で、yaw=0 で -Z 方向へ上る。
// L字階段の position は下段の手前端の中心で、yaw=0 で +X 方向へ上り、
// turn:'left'（既定）で -Z 方向、turn:'right' で +Z 方向へ曲がる。
// 階段アニメーションもこのプラグインが持つ。移動側が測る地面の勾配
// （pose context の slope）を受けて、足の振り上げと前傾を段の急さに
// 合わせる gaitModifier を player:pose-context / player:remote-pose-context
// へ足す。プラグインを外すと階段の動きは付かず、平地の歩行になる。
export const MAX_STEP_HEIGHT = 0.12;
// 手すり上桟の中心は、踏み面の段鼻を結ぶ線（平らな所では床）から
// 垂直にこの高さ。直線・L字・踊り場・吹き抜けで共通の物差し。
export const RAIL_HEIGHT = 0.95;
const MID_RAIL_HEIGHT = 0.5;
const POST_HALF = 0.045;
const DEG = Math.PI / 180;

// 勾配（進んだ距離に対する高さの変化。上りが正）を、階段の動きの強さ 0〜1 にする。
// カジノの階段（1段約11.8cm・踏み面30cm）は勾配約0.39で、強さ約0.65になる
export const slopeAmount = (slope) =>
  Math.min(1, Math.max(0, Math.abs(Number(slope) || 0) / 0.6));

// 勾配から歩行の調整を作る。Core の姿勢計算へ渡す gaitModifier の形:
//   leg(u): 歩行周期 u（0=接地、0.5〜1=遊脚期）での股関節・膝の追加角度（度）
//   arm: 腕振りの追加（度）/ lean: 前傾の追加（ラジアン）
// 上りでは遊脚期に大きく振り上げて段を越え、下りでは立脚期に膝を曲げて
// 衝撃を受け、遊脚の振り上げは控えめにする。着地の瞬間は平地と同じに戻る。
export function stairGaitModifier(slope) {
  const value = Math.min(1, Math.max(-1, Number(slope) || 0));
  const amt = slopeAmount(value);
  if (!amt) return null;
  return {
    leg(u) {
      const swing = Math.max(0, Math.sin(Math.PI * (u - 0.5) * 2)) ** 1.5;
      const stance = Math.max(0, Math.sin(Math.PI * u * 2)) ** 1.5;
      return value > 0
        ? { hip: 26 * amt * swing, knee: 48 * amt * swing }
        : { hip: 8 * amt * stance, knee: 22 * amt * stance + 10 * amt * swing };
    },
    arm: value > 0 ? 10 * amt : 0,
    lean: (value > 0 ? 13 * amt : -4 * amt) * DEG
  };
}

// 既に別の gaitModifier があれば重ねる（両方の調整を足す）
function composeGaitModifier(existing, slope) {
  const stair = stairGaitModifier(slope);
  if (!stair) return existing;
  if (!existing) return stair;
  return {
    leg(u) {
      const a = existing.leg?.(u) ?? {};
      const b = stair.leg(u);
      return { hip: (Number(a.hip) || 0) + b.hip, knee: (Number(a.knee) || 0) + b.knee };
    },
    arm: (Number(existing.arm) || 0) + stair.arm,
    lean: (Number(existing.lean) || 0) + stair.lean
  };
}

export function planStairs({ height, steps, tread = 0.28, maxStepHeight = MAX_STEP_HEIGHT } = {}) {
  if (!Number.isFinite(height) || height <= 0)
    throw new Error(`addStairs: height は正の数で指定してください（受け取った値: ${height}）`);
  if (!Number.isFinite(tread) || tread < 0.16)
    throw new Error(`addStairs: tread（踏み面）は0.16m以上で指定してください（受け取った値: ${tread}）`);
  const minSteps = Math.ceil(height / maxStepHeight - 1e-9);
  const count = steps ?? minSteps;
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`addStairs: steps は1以上の整数で指定してください（受け取った値: ${steps}）`);
  if (count < minSteps)
    throw new Error(
      `addStairs: 高さ${height}mを${count}段にすると1段${(height / count).toFixed(3)}mで、`
      + `歩いて上れる上限${maxStepHeight}mを超えます。steps は${minSteps}以上にしてください`);
  return {
    height, steps: count, tread,
    stepHeight: height / count,
    run: count * tread,
    slope: height / (count * tread)
  };
}

function rotateXZ(x, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [x * c + z * s, -x * s + z * c];
}

function rectCollider(id, cx, cz, w, d, position, yaw, extra) {
  const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
    .map(([lx, lz]) => {
      const [rx, rz] = rotateXZ(cx + lx, cz + lz, yaw);
      return [position[0] + rx, position[2] + rz];
    });
  const xs = corners.map((c) => c[0]), zs = corners.map((c) => c[1]);
  return {
    id, polygon: corners,
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minZ: Math.min(...zs), maxZ: Math.max(...zs),
    ...extra
  };
}

// ローカル座標のコライダーを position/yaw でワールド座標へ移す。
function transformCollider(collider, position = [0, 0, 0], yaw = 0) {
  const baseY = position[1] ?? 0;
  const corners = collider.polygon
    ?? [[collider.minX, collider.minZ], [collider.maxX, collider.minZ],
      [collider.maxX, collider.maxZ], [collider.minX, collider.maxZ]];
  const polygon = corners.map(([x, z]) => {
    const [rx, rz] = rotateXZ(x, z, yaw);
    return [position[0] + rx, position[2] + rz];
  });
  const xs = polygon.map((c) => c[0]), zs = polygon.map((c) => c[1]);
  return {
    ...collider, polygon,
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minZ: Math.min(...zs), maxZ: Math.max(...zs),
    ...(collider.minY !== undefined ? { minY: collider.minY + baseY } : {}),
    ...(collider.topY !== undefined ? { topY: collider.topY + baseY } : {})
  };
}

// 箱パーツのUVをメートル単位の実寸にする。面ごとにワールド座標
// （phase は階段グループの位置）で位相を取るため、隣り合う段や床と
// 木目の尺度・位相が揃い、段ごとに同じ模様が繰り返されない。
// u は木目の流れ方向: 上面は幅の長い方、側面は水平方向。
// vertical は縦框など木目を縦に流す部品用。素材側は map.repeat に
// 1/タイル寸法（メートル）を入れて使う。
function metricBoxUV(geometry, position, phase, vertical) {
  const { width, depth } = geometry.parameters;
  const pos = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = phase[0] + position[0] + pos.getX(i);
    const y = phase[1] + position[1] + pos.getY(i);
    const z = phase[2] + position[2] + pos.getZ(i);
    const nx = Math.abs(normal.getX(i)), ny = Math.abs(normal.getY(i));
    let u, v;
    if (ny > 0.5) [u, v] = depth > width ? [z, x] : [x, z];
    else if (nx > 0.5) [u, v] = [z, y];
    else [u, v] = [x, y];
    if (vertical) [u, v] = [v, u];
    uv.setXY(i, u, v);
  }
  return geometry;
}

// ランナーのUV: u はランナー幅方向（0〜1）、v は入口からの経路距離
// （メートル）。段・踊り場・曲がりをまたいでも模様が途切れない。
// 素材側は map.repeat.y に 1/模様の周期（メートル）を入れて使う。
function runnerUV(geometry, uvAt) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = uvAt(pos.getX(i), pos.getY(i), pos.getZ(i));
    uv.setXY(i, u, v);
  }
  return geometry;
}

// ランナーの曲がり角（正方形）。上面は、+x へ進む側と -z へ曲がる側（turn が -1 なら +z）の
// 三角形2枚に分け、それぞれの進む向きに模様を合わせる
function runnerCorner(size, thickness, turn, distance) {
  const half = size / 2;
  const box = new THREE.BoxGeometry(size, thickness, size);
  const uvAt = (x, z, north) => north
    ? [0.5 + x / size, distance - z] : [0.5 + z / size, distance + x];
  runnerUV(box, (x, y, z) => uvAt(x, turn * z, false));
  // 上面（3番目の面。頂点は 8〜11、並びは 12〜17）を、内側と外側の隅を結ぶ線で分け直す
  const corners = [[-1, -1], [-1, 1], [1, 1], [-1, -1], [1, 1], [1, -1]];
  const position = [...box.attributes.position.array];
  const normal = [...box.attributes.normal.array];
  const uv = [...box.attributes.uv.array];
  const index = [...box.index.array];
  corners.forEach(([x, z], i) => {
    // 裏返る向きでは、並びを逆にして上を向かせる
    index[12 + (turn > 0 ? i : Math.floor(i / 3) * 3 + (2 - i % 3))] = position.length / 3;
    position.push(x * half, thickness / 2, turn * z * half);
    normal.push(0, 1, 0);
    uv.push(...uvAt(x * half, z * half, i >= 3));
  });
  box.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  box.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  box.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  box.setIndex(index);
  return box;
}

// 複数の静的パーツをローカル座標で1つのBufferGeometryへまとめる。
// 階段は完成後に動かないため、段ごとのMeshをGPUへ送らず、材質・役割ごとに描画する。
// part.metricUV が真の箱は実寸UVに書き換える（'vertical' は木目縦方向）。
function addMergedParts(group, parts, material, name,
  { castShadow = false, receiveShadow = false, phase = [0, 0, 0] } = {}) {
  if (!parts.length) return null;
  const geometries = parts.map(({ geometry, position, rotation = [0, 0, 0], quaternion, metricUV }) => {
    if (metricUV) metricBoxUV(geometry, position, phase, metricUV === 'vertical');
    const q = quaternion ?? new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation));
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...position),
      q,
      new THREE.Vector3(1, 1, 1)
    );
    return geometry.applyMatrix4(matrix);
  });
  const merged = mergeGeometries(geometries, false);
  for (const geometry of geometries) geometry.dispose();
  if (!merged) throw new Error(`stairs: ${name} のジオメトリを結合できませんでした`);
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.matrixAutoUpdate = false;
  group.add(mesh);
  return mesh;
}

// 2点を結ぶ箱のパーツ。長軸は2点方向、幅は水平面内で経路に直交、
// 厚みはそれに直交する向き（勾配では上桟の上面が勾配と平行になる）。
function boxBetween(a, b, width, thickness, metricUV = false) {
  const from = new THREE.Vector3(a.x, a.y, a.z);
  const to = new THREE.Vector3(b.x, b.y, b.z);
  const dir = to.clone().sub(from);
  const length = dir.length();
  dir.normalize();
  const widthAxis = new THREE.Vector3(0, 1, 0).cross(dir);
  if (widthAxis.lengthSq() < 1e-9) widthAxis.set(1, 0, 0);
  widthAxis.normalize();
  const thickAxis = dir.clone().cross(widthAxis).normalize();
  const quaternion = new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(widthAxis, thickAxis, dir));
  const mid = from.add(to).multiplyScalar(0.5);
  return {
    geometry: new THREE.BoxGeometry(width, thickness, length),
    position: [mid.x, mid.y, mid.z],
    quaternion,
    metricUV
  };
}

function resolveMaterials(materials, { color = 0x73503b, treadColor = 0x312721, railColor = 0xc6a36a } = {}) {
  const owned = new Set();
  const mat = (key, fallback) => {
    if (materials[key]) return materials[key];
    const created = new THREE.MeshStandardMaterial({ color: fallback, roughness: 0.75 });
    owned.add(created);
    return created;
  };
  const body = mat('body', color);
  return {
    body,
    tread: mat('tread', treadColor),
    rail: mat('rail', railColor),
    // 手すりの上桟と親柱は本体と同じ木。materials.railTop で替えられる。
    railTop: materials.railTop ?? body,
    trim: materials.trim ?? mat('tread', treadColor),
    runner: materials.runner ?? null,
    owned
  };
}

function makeDispose(group, ownedMaterials, extra = []) {
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    group.removeFromParent();
    group.traverse((object) => object.geometry?.dispose());
    for (const item of extra) item.dispose?.();
    for (const material of ownedMaterials) material.dispose();
    ownedMaterials.clear();
  };
}

// 手すりの経路を1本の折れ線として作る。直線階段・L字階段・踊り場・
// 吹き抜け・メザニンで同じ意匠と接合規則を共有するための部品。
//
// paths: 経路の配列。各経路は点の配列か { id, points }。
//   点は { x, y, z, post? } か [x, y, z]。y はその場所の歩行面の高さ
//   （階段では段鼻を結ぶ線、平らな所では床）。上桟中心は y+RAIL_HEIGHT、
//   中桟中心は y+0.5、縦棒の下端は y（歩行面・段鼻線・笠木の上）に座る。
//   post を省略した中間の点には親柱が立つ（角の接合は親柱と笠木で受ける）。
//   端点は post:true を書いた時だけ親柱になる。
// options: materials { railTop, rail } / color / railColor /
//   idPrefix（コライダーとMesh名の接頭辞）/ balusterSpacing（既定0.42）/
//   curb（縦棒の下に笠木を敷く。床縁の手すり用）/
//   transform { position, yaw }（点がローカル座標のとき、コライダーを
//   ワールド座標へ移す。group 自体はローカル座標のまま）
export function createRailing(paths, {
  materials = {}, color, railColor, idPrefix = 'rail',
  balusterSpacing = 0.42, curb = false, transform = null
} = {}) {
  if (!Array.isArray(paths) || !paths.length)
    throw new Error('createRailing: paths は経路の配列で指定してください');
  if (!Number.isFinite(balusterSpacing) || balusterSpacing <= 0.1)
    throw new Error(`createRailing: balusterSpacing は0.1mより大きく指定してください（受け取った値: ${balusterSpacing}）`);
  const mats = resolveMaterials(materials, { color, railColor });
  const group = new THREE.Group();
  const woodParts = [], metalParts = [], curbParts = [];
  const colliders = [];
  const balusters = [];
  const pathData = [];

  const normalizePoint = (point, pathIndex, pointIndex, count) => {
    const p = Array.isArray(point) ? { x: point[0], y: point[1], z: point[2] } : point;
    if (![p?.x, p?.y, p?.z].every(Number.isFinite))
      throw new Error(`createRailing: 経路${pathIndex}の点${pointIndex}は有限の x/y/z で指定してください`);
    const interior = pointIndex > 0 && pointIndex < count - 1;
    return { x: p.x, y: p.y, z: p.z, post: p.post ?? interior, railY: p.y + RAIL_HEIGHT };
  };

  paths.forEach((path, pathIndex) => {
    const rawPoints = Array.isArray(path) ? path : path?.points;
    const pathId = Array.isArray(path) ? `${idPrefix}-${pathIndex}` : (path.id ?? `${idPrefix}-${pathIndex}`);
    if (!Array.isArray(rawPoints) || rawPoints.length < 2)
      throw new Error(`createRailing: 経路${pathIndex}は2点以上で指定してください`);
    const points = rawPoints.map((p, i) => normalizePoint(p, pathIndex, i, rawPoints.length));
    const segments = [];

    // 親柱と笠木。柱は歩行面から上桟上面まで、笠木はその上に載る。
    points.forEach((point, i) => {
      if (!point.post) return;
      const incoming = i > 0 ? points[i - 1] : null;
      const outgoing = i < points.length - 1 ? points[i + 1] : null;
      const ref = incoming ?? outgoing;
      const yaw = Math.atan2(point.x - ref.x, point.z - ref.z)
        + (incoming ? 0 : Math.PI);
      const height = RAIL_HEIGHT + 0.03;
      woodParts.push({
        geometry: new THREE.BoxGeometry(POST_HALF * 2, height, POST_HALF * 2),
        position: [point.x, point.y + height / 2, point.z],
        rotation: [0, yaw, 0]
      });
      woodParts.push({
        geometry: new THREE.BoxGeometry(0.15, 0.03, 0.15),
        position: [point.x, point.railY + 0.045, point.z],
        rotation: [0, yaw, 0]
      });
    });

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const length = Math.hypot(dx, dy, dz);
      const horizontal = Math.hypot(dx, dz);
      if (length < 0.05 || horizontal < 0.03)
        throw new Error(`createRailing: 経路${pathIndex}の区間${i}が短すぎます（長さ${length.toFixed(3)}m）`);
      const dir = { x: dx / length, y: dy / length, z: dz / length };
      // 親柱のある端では、上桟・中桟を柱の面までで止める（突き出さない・隙間は笠木が覆う）
      const trimStart = a.post ? POST_HALF : 0;
      const trimEnd = b.post ? POST_HALF : 0;
      const railFrom = {
        x: a.x + dir.x * trimStart, y: a.railY + dir.y * trimStart, z: a.z + dir.z * trimStart
      };
      const railTo = {
        x: b.x - dir.x * trimEnd, y: b.railY - dir.y * trimEnd, z: b.z - dir.z * trimEnd
      };
      woodParts.push(boxBetween(railFrom, railTo, 0.1, 0.06));
      const midDrop = RAIL_HEIGHT - MID_RAIL_HEIGHT;
      metalParts.push(boxBetween(
        { ...railFrom, y: railFrom.y - midDrop },
        { ...railTo, y: railTo.y - midDrop },
        0.05, 0.03
      ));
      if (curb) {
        // 笠木の上面が歩行面（床縁）の高さに来るよう、中心を厚みの半分下げる
        curbParts.push(boxBetween(
          { x: a.x, y: a.y - 0.02, z: a.z },
          { x: b.x, y: b.y - 0.02, z: b.z },
          0.12, 0.04
        ));
      }

      // 縦棒: 区間を等分して約0.42m以下間隔に。下端は歩行面・段鼻線の上、
      // 上端は上桟下面へ少し食い込ませて隙間を作らない。
      const spans = Math.max(1, Math.ceil(length / balusterSpacing));
      const addBaluster = (t, radius) => {
        const x = a.x + dx * t, z = a.z + dz * t, baseY = a.y + dy * t;
        const topY = baseY + RAIL_HEIGHT - 0.02;
        metalParts.push({
          geometry: new THREE.CylinderGeometry(radius, radius, topY - baseY, 8),
          position: [x, (baseY + topY) / 2, z]
        });
        balusters.push({ x, z, baseY, topY, pathId });
      };
      for (let s = 1; s < spans; s++) {
        const along = (s / spans) * length;
        if (a.post && along < 0.14) continue;
        if (b.post && length - along < 0.14) continue;
        addBaluster(s / spans, 0.016);
      }
      // 親柱のない端は、端から少し入った所に太めの端縦棒を立てる
      if (!a.post) addBaluster(Math.min(0.04, length / 4) / length, 0.024);
      if (!b.post) addBaluster(1 - Math.min(0.04, length / 4) / length, 0.024);

      // コライダーは水平方向に約1.12m以下へ割る。minY/topY はその小区間の
      // 歩行面から手すり上面まで。下を通れる高さでは判定を素通りさせる。
      const chunks = Math.max(1, Math.ceil(horizontal / 1.12));
      for (let c = 0; c < chunks; c++) {
        const t0 = c / chunks, t1 = (c + 1) / chunks;
        const p0 = { x: a.x + dx * t0, y: a.y + dy * t0, z: a.z + dz * t0 };
        const p1 = { x: a.x + dx * t1, y: a.y + dy * t1, z: a.z + dz * t1 };
        const hx = p1.x - p0.x, hz = p1.z - p0.z;
        const hLen = Math.hypot(hx, hz) || 1;
        const nx = (-hz / hLen) * 0.04, nz = (hx / hLen) * 0.04;
        const polygon = [
          [p0.x + nx, p0.z + nz], [p1.x + nx, p1.z + nz],
          [p1.x - nx, p1.z - nz], [p0.x - nx, p0.z - nz]
        ];
        const xs = polygon.map((p) => p[0]), zs = polygon.map((p) => p[1]);
        colliders.push({
          id: `${pathId}-${i}-${c}`, polygon,
          minX: Math.min(...xs), maxX: Math.max(...xs),
          minZ: Math.min(...zs), maxZ: Math.max(...zs),
          minY: Math.min(p0.y, p1.y),
          topY: Math.max(p0.y, p1.y) + RAIL_HEIGHT
        });
      }
      segments.push({ from: a, to: b, railFrom, railTo, length });
    }
    pathData.push({ id: pathId, points, segments });
  });

  addMergedParts(group, woodParts, mats.railTop, `${idPrefix}-rails`, { castShadow: true });
  addMergedParts(group, metalParts, mats.rail, `${idPrefix}-rail-posts`, { castShadow: true });
  if (curbParts.length)
    addMergedParts(group, curbParts, mats.railTop, `${idPrefix}-rail-curb`, { castShadow: true, receiveShadow: true });

  const worldColliders = transform
    ? colliders.map((c) => transformCollider(c, transform.position, transform.yaw ?? 0))
    : colliders;
  return {
    group, colliders: worldColliders, paths: pathData, balusters,
    dispose: makeDispose(group, mats.owned)
  };
}

export function createStairs({
  height, steps, tread = 0.28, width = 1, position = [0, 0, 0], yaw = 0,
  railing = 'both', color = 0x73503b, treadColor = 0x312721, railColor = 0xc6a36a,
  runner = false, materials = {}
} = {}) {
  if (!Number.isFinite(width) || width < 0.4)
    throw new Error(`addStairs: width は0.4m以上で指定してください（受け取った値: ${width}）`);
  if (!['both', 'left', 'right', false].includes(railing))
    throw new Error(`addStairs: railing は 'both' / 'left' / 'right' / false で指定してください（受け取った値: ${railing}）`);
  const plan = planStairs({ height, steps, tread });
  const mats = resolveMaterials(materials, { color, treadColor, railColor });
  const group = new THREE.Group();
  group.position.set(position[0], position[1] ?? 0, position[2]);
  group.rotation.y = yaw;
  group.updateMatrix();
  const baseY = position[1] ?? 0;
  const colliders = [];
  const stepList = [];
  const bodyParts = [], nosingParts = [], runnerParts = [];
  for (let i = 0; i < plan.steps; i++) {
    const topY = (i + 1) * plan.stepHeight;
    const cz = -tread / 2 - i * tread;
    bodyParts.push({
      geometry: new THREE.BoxGeometry(width, Math.max(0.001, topY - 0.024), tread),
      // 段鼻が踏み面を覆う。胴体の天面を段鼻の下面まで下げ、同一平面の重なりによるZ-fightingを防ぐ。
      position: [0, (topY - 0.024) / 2, cz],
      metricUV: true
    });
    // 段鼻（踏み面の手前端の張り出し）
    nosingParts.push({
      geometry: new THREE.BoxGeometry(width + 0.02, 0.024, tread + 0.035),
      position: [0, topY - 0.012, cz + 0.017],
      metricUV: true
    });
    if (runner) {
      const rw = Math.min(width * 0.58, width - 0.24);
      // v は入口からの経路距離。踏み面と蹴上げで連続させる
      runnerParts.push({
        geometry: runnerUV(new THREE.BoxGeometry(rw, 0.008, tread + 0.02),
          (lx, ly, lz) => [lx / rw + 0.5, topY - (cz + 0.01 + lz) + ly - 0.004]),
        position: [0, topY + 0.004, cz + 0.01]
      });
      runnerParts.push({
        geometry: runnerUV(new THREE.BoxGeometry(rw, plan.stepHeight, 0.008),
          (lx, ly) => [lx / rw + 0.5, i * tread + topY - plan.stepHeight / 2 + ly]),
        position: [0, topY - plan.stepHeight / 2, cz + tread / 2 + 0.004]
      });
    }
    stepList.push({ index: i, topY: baseY + topY, centerZ: cz });
    // 歩行の支持高さは段ごとに必要。描画Meshとは独立して軽量な判定データを残す。
    colliders.push(rectCollider(`stairs-step-${i}`, 0, cz, width, tread, position, yaw,
      { topY: baseY + topY }));
  }
  addMergedParts(group, bodyParts, mats.body, 'stairs-body',
    { castShadow: true, receiveShadow: true, phase: position });
  addMergedParts(group, nosingParts, mats.tread, 'stairs-nosing',
    { receiveShadow: true, phase: position });
  if (runner) {
    const runnerMat = mats.runner ?? new THREE.MeshStandardMaterial({ color: 0x792b36, roughness: 0.95 });
    if (!mats.runner) mats.owned.add(runnerMat);
    addMergedParts(group, runnerParts, runnerMat, 'stairs-runner', { receiveShadow: true });
  }

  // 側板（ささら桁）を左右まとめて1 draw call にする。
  const slopeAngle = Math.atan2(height, plan.run);
  const stringerParts = [-1, 1].map((side) => ({
    geometry: new THREE.BoxGeometry(0.045, 0.3, Math.hypot(height, plan.run) + 0.1),
    position: [side * (width / 2 + 0.012), height / 2 - 0.06, -plan.run / 2],
    rotation: [slopeAngle, 0, 0],
    metricUV: true
  }));
  const stringerMesh = addMergedParts(group, stringerParts, mats.body, 'stairs-stringer',
    { castShadow: true, receiveShadow: true, phase: position });
  if (stringerMesh) stringerMesh.userData.slopeAngle = slopeAngle;

  // 手すりは経路ビルダーで。段鼻を結ぶ線から RAIL_HEIGHT の高さを保ち、
  // 長さは勾配長ちょうどで手前端・上端から突き出さない。
  const sides = railing === 'both' ? [-1, 1] : railing === 'left' ? [-1] : railing === 'right' ? [1] : [];
  let railingApi = null;
  if (sides.length) {
    railingApi = createRailing(
      sides.map((side) => ({
        id: `stairs-rail-${side < 0 ? 'left' : 'right'}`,
        points: [
          { x: side * width / 2, y: 0, z: 0, post: false },
          { x: side * width / 2, y: height, z: -plan.run, post: false }
        ]
      })),
      {
        materials: { railTop: mats.railTop, rail: mats.rail },
        idPrefix: 'stairs',
        transform: { position, yaw }
      }
    );
    for (const child of [...railingApi.group.children]) group.add(child);
    colliders.push(...railingApi.colliders);
    const railMesh = group.children.find((c) => c.name === 'stairs-rails');
    if (railMesh) railMesh.userData.slopeAngle = slopeAngle;
  }
  return {
    group, colliders, plan, steps: stepList, slope: plan.slope,
    topY: baseY + height, railing: railingApi,
    dispose: makeDispose(group, mats.owned)
  };
}

// L字階段。下段を上って踊り場で直角に曲がり、上段を上る。
// ローカル座標: 下段の手前端中心が原点、下段は +X 方向へ上る。
// turn:'left' は -Z 方向、turn:'right' は +Z 方向へ曲がる。
// 踊り場は幅×幅で、下段の先（x=lowerRun..lowerRun+width）に付く。
// 手すりは内側（曲がる側）と外側の2経路を、親柱で接合する一続きの
// 折れ線として作る。upperOuterRail:false は上段の外側が壁に付く場合で、
// 上段外側の手すりと側面仕上げを省く（下段外側と踊り場外縁は残る）。
export function createLStairs({
  height, steps, lowerSteps, tread = 0.28, width = 1, position = [0, 0, 0], yaw = 0,
  turn = 'left', railing = 'both', upperOuterRail = true,
  color = 0x73503b, treadColor = 0x312721, railColor = 0xc6a36a,
  runner = false, materials = {}
} = {}) {
  if (!Number.isFinite(width) || width < 0.4)
    throw new Error(`addLStairs: width は0.4m以上で指定してください（受け取った値: ${width}）`);
  if (!['left', 'right'].includes(turn))
    throw new Error(`addLStairs: turn は 'left' / 'right' で指定してください（受け取った値: ${turn}）`);
  if (!['both', 'inner', 'outer', false].includes(railing))
    throw new Error(`addLStairs: railing は 'both' / 'inner' / 'outer' / false で指定してください（受け取った値: ${railing}）`);
  if (typeof upperOuterRail !== 'boolean')
    throw new Error(`addLStairs: upperOuterRail は true / false で指定してください（受け取った値: ${upperOuterRail}）`);
  const plan = planStairs({ height, steps, tread });
  if (!Number.isInteger(lowerSteps) || lowerSteps < 1 || lowerSteps >= plan.steps)
    throw new Error(
      `addLStairs: lowerSteps は1以上${plan.steps - 1}以下（全${plan.steps}段）の整数で指定してください（受け取った値: ${lowerSteps}）`);
  const upperSteps = plan.steps - lowerSteps;
  const lowerRun = lowerSteps * tread;
  const upperRun = upperSteps * tread;
  const lowerHeight = lowerSteps * plan.stepHeight;
  const s = turn === 'left' ? 1 : -1;
  const innerZ = -s * width / 2;
  const outerZ = s * width / 2;
  const upperTopZ = innerZ - s * upperRun;
  const mats = resolveMaterials(materials, { color, treadColor, railColor });
  const group = new THREE.Group();
  group.position.set(position[0], position[1] ?? 0, position[2]);
  group.rotation.y = yaw;
  group.updateMatrix();
  const baseY = position[1] ?? 0;
  const colliders = [];
  const stepList = [];
  const bodyParts = [], nosingParts = [], runnerParts = [], trimParts = [];
  const runnerWidth = Math.min(width * 0.58, width - 0.24);

  const addStep = (flight, index, topY, cx, cz, w, d, nosing) => {
    bodyParts.push({
      geometry: new THREE.BoxGeometry(w, Math.max(0.001, topY - 0.024), d),
      position: [cx, (topY - 0.024) / 2, cz],
      metricUV: true
    });
    nosingParts.push({
      geometry: new THREE.BoxGeometry(nosing.w, 0.024, nosing.d),
      position: [nosing.x, topY - 0.012, nosing.z],
      metricUV: true
    });
    stepList.push({
      flight, index, topY: baseY + topY, centerX: cx, centerZ: cz, width, depth: tread
    });
    colliders.push(rectCollider(
      `stairs-${flight}-step-${index}`, cx, cz, w, d, position, yaw, { topY: baseY + topY }));
  };

  for (let i = 0; i < lowerSteps; i++) {
    const topY = (i + 1) * plan.stepHeight;
    const x0 = i * tread;
    addStep('lower', i, topY, x0 + tread / 2, 0, tread, width,
      { x: x0 + (tread - 0.035) / 2, z: 0, w: tread + 0.035, d: width + 0.02 });
    if (runner) {
      // v は入口からの経路距離（進んだ水平距離＋上った高さ）で連続させる
      runnerParts.push({
        geometry: runnerUV(new THREE.BoxGeometry(tread + 0.02, 0.008, runnerWidth),
          (lx, ly, lz) => [0.5 + s * lz / runnerWidth, x0 + tread / 2 - 0.01 + lx + topY + ly - 0.004]),
        position: [x0 + tread / 2 - 0.01, topY + 0.004, 0]
      });
      runnerParts.push({
        geometry: runnerUV(new THREE.BoxGeometry(0.008, plan.stepHeight, runnerWidth),
          (lx, ly, lz) => [0.5 + s * lz / runnerWidth, x0 + topY - plan.stepHeight / 2 + ly]),
        position: [x0 - 0.004, topY - plan.stepHeight / 2, 0]
      });
    }
  }

  // 踊り場（幅×幅）。上面は下段の最上段と同じ高さで、上段の1段目へ続く。
  const landingCx = lowerRun + width / 2;
  bodyParts.push({
    geometry: new THREE.BoxGeometry(width, Math.max(0.001, lowerHeight - 0.024), width),
    position: [landingCx, (lowerHeight - 0.024) / 2, 0],
    metricUV: true
  });
  nosingParts.push({
    // 下段の最上段と同じ高さのため、入口側は張り出さない
    geometry: new THREE.BoxGeometry(width + 0.01, 0.024, width + 0.02),
    position: [landingCx + 0.005, lowerHeight - 0.012, 0],
    metricUV: true
  });
  colliders.push(rectCollider('stairs-landing', landingCx, 0, width, width, position, yaw,
    { topY: baseY + lowerHeight }));
  // 踊り場入口までのランナー経路距離。以後は踊り場の中心線に沿って数える
  const runnerS0 = lowerRun + lowerHeight;
  if (runner) {
    // ランナーは踊り場で曲がって上段の中心へつながる。重なりを作らず、
    // 東向き区間・角の正方形・北向き区間の3枚に分ける。角は内側と外側の隅を
    // 結ぶ線で2つに分け、留め継ぎ（マイター）のように模様を曲げる。
    const leg = width / 2 - runnerWidth / 2;
    runnerParts.push({
      geometry: runnerUV(new THREE.BoxGeometry(leg, 0.008, runnerWidth),
        (lx, ly, lz) => [0.5 + s * lz / runnerWidth, runnerS0 + leg / 2 + lx]),
      position: [lowerRun + leg / 2, lowerHeight + 0.004, 0]
    });
    runnerParts.push({
      geometry: runnerCorner(runnerWidth, 0.008, s, runnerS0 + width / 2),
      position: [landingCx, lowerHeight + 0.004, 0]
    });
    runnerParts.push({
      geometry: runnerUV(new THREE.BoxGeometry(runnerWidth, 0.008, leg),
        (lx, ly, lz) => [0.5 + lx / runnerWidth,
          runnerS0 + width / 2 + runnerWidth / 2 + leg / 2 - s * lz]),
      position: [landingCx, lowerHeight + 0.004, -s * (runnerWidth / 2 + leg / 2)]
    });
  }

  for (let j = 0; j < upperSteps; j++) {
    const topY = lowerHeight + (j + 1) * plan.stepHeight;
    const zNear = innerZ - s * j * tread;
    const cz = zNear - s * tread / 2;
    addStep('upper', j, topY, landingCx, cz, width, tread,
      { x: landingCx, z: cz + s * 0.017, w: width + 0.02, d: tread + 0.035 });
    if (runner) {
      // 経路距離は踊り場中心線の続き（幅の分だけ進んでから上段へ）
      const base = runnerS0 + width / 2 - lowerHeight;
      runnerParts.push({
        geometry: runnerUV(new THREE.BoxGeometry(runnerWidth, 0.008, tread + 0.02),
          (lx, ly, lz) => [0.5 + lx / runnerWidth,
            base + topY + ly - 0.004 - s * (cz + s * 0.01 + lz)]),
        position: [landingCx, topY + 0.004, cz + s * 0.01]
      });
      runnerParts.push({
        geometry: runnerUV(new THREE.BoxGeometry(runnerWidth, plan.stepHeight, 0.008),
          (lx, ly, lz) => [0.5 + lx / runnerWidth,
            base + topY - plan.stepHeight / 2 + ly - s * (zNear + s * 0.004 + lz)]),
        position: [landingCx, topY - plan.stepHeight / 2, zNear + s * 0.004]
      });
    }
  }

  // 側面の仕上げ。無地の大きな板にせず、笠木・巾木・縦框・横框で
  // 腰壁と同じ枠付きパネルにする。笠木の上面は段鼻線（縦棒の下端）に合う。
  const panelFace = ({ start, dir, outward, length, topAt }) => {
    const at = (d, out, y) => ({
      x: start.x + dir.x * d + outward.x * out,
      y,
      z: start.z + dir.z * d + outward.z * out
    });
    trimParts.push(boxBetween(at(0, 0.01, topAt(0) - 0.02), at(length, 0.01, topAt(length) - 0.02), 0.07, 0.04, true));
    trimParts.push(boxBetween(at(0, 0.015, 0.06), at(length, 0.015, 0.06), 0.03, 0.12, true));
    const stileAt = (d) => {
      const h = topAt(d) - 0.04 - 0.12;
      if (h < 0.18) return;
      const p = at(d, 0.015, 0.12 + h / 2);
      trimParts.push({
        geometry: new THREE.BoxGeometry(dir.x !== 0 ? 0.07 : 0.03, h, dir.x !== 0 ? 0.03 : 0.07),
        position: [p.x, p.y, p.z],
        metricUV: 'vertical'
      });
    };
    const stiles = [0.06];
    for (let d = 0.84; d < length - 0.1; d += 0.84) stiles.push(d);
    stiles.push(length - 0.06);
    for (const d of stiles) stileAt(d);
    for (const y of [0.92, 1.84]) {
      if (topAt(length) <= y + 0.18) continue;
      // 横框の端は縦框に納める（パネルの途中で切れて浮かないように）
      const d0 = stiles.find((d) => topAt(d) > y + 0.08) ?? length;
      if (length - d0 < 0.2) continue;
      // 縦框より少し薄くし、交わる所で面が揃わないようにする
      trimParts.push(boxBetween(at(d0, 0.012, y), at(length, 0.012, y), 0.024, 0.05, true));
    }
  };
  const slope = plan.slope;
  const landingTrimY = lowerHeight - 0.024; // 踊り場の笠木と角の縦框は、床板の下面に納める
  panelFace({
    start: { x: 0, z: innerZ }, dir: { x: 1, z: 0 }, outward: { x: 0, z: -s },
    length: lowerRun, topAt: (d) => slope * d
  });
  panelFace({
    start: { x: 0, z: outerZ }, dir: { x: 1, z: 0 }, outward: { x: 0, z: s },
    length: lowerRun, topAt: (d) => slope * d
  });
  panelFace({
    start: { x: lowerRun, z: outerZ }, dir: { x: 1, z: 0 }, outward: { x: 0, z: s },
    length: width, topAt: () => landingTrimY
  });
  panelFace({
    start: { x: lowerRun, z: innerZ }, dir: { x: 0, z: -s }, outward: { x: -1, z: 0 },
    length: upperRun, topAt: (d) => lowerHeight + slope * d
  });
  if (upperOuterRail) {
    panelFace({
      start: { x: lowerRun + width, z: outerZ }, dir: { x: 0, z: -s }, outward: { x: 1, z: 0 },
      length: width, topAt: () => landingTrimY
    });
    panelFace({
      start: { x: lowerRun + width, z: innerZ }, dir: { x: 0, z: -s }, outward: { x: 1, z: 0 },
      length: upperRun, topAt: (d) => lowerHeight + slope * d
    });
  }
  // 踊り場の角の縦框（笠木の接合部を納める）
  for (const [cx, cz] of [[lowerRun, innerZ], [lowerRun, outerZ],
    ...(upperOuterRail ? [[lowerRun + width, innerZ], [lowerRun + width, outerZ]] : [])]) {
    trimParts.push({
      geometry: new THREE.BoxGeometry(0.07, landingTrimY, 0.07),
      position: [cx, landingTrimY / 2, cz],
      metricUV: 'vertical'
    });
  }

  addMergedParts(group, bodyParts, mats.body, 'stairs-body',
    { castShadow: true, receiveShadow: true, phase: position });
  addMergedParts(group, nosingParts, mats.tread, 'stairs-nosing',
    { receiveShadow: true, phase: position });
  addMergedParts(group, trimParts, mats.trim, 'stairs-panel-trim',
    { castShadow: true, receiveShadow: true, phase: position });
  if (runner) {
    const runnerMat = mats.runner ?? new THREE.MeshStandardMaterial({ color: 0x792b36, roughness: 0.95 });
    if (!mats.runner) mats.owned.add(runnerMat);
    addMergedParts(group, runnerParts, runnerMat, 'stairs-runner', { receiveShadow: true });
  }

  const innerPath = {
    id: 'stairs-rail-inner',
    points: [
      { x: 0, y: 0, z: innerZ, post: true },
      { x: lowerRun, y: lowerHeight, z: innerZ, post: true },
      { x: lowerRun, y: height, z: upperTopZ, post: false }
    ]
  };
  const outerPoints = [
    { x: 0, y: 0, z: outerZ, post: true },
    { x: lowerRun, y: lowerHeight, z: outerZ, post: true },
    // 壁側で終わる場合は、親柱が壁へめり込まないよう少し手前で受ける
    { x: lowerRun + width - (upperOuterRail ? 0 : 0.05), y: lowerHeight, z: outerZ, post: !upperOuterRail }
  ];
  if (upperOuterRail) {
    outerPoints.push(
      { x: lowerRun + width, y: lowerHeight, z: innerZ, post: true },
      { x: lowerRun + width, y: height, z: upperTopZ, post: false }
    );
  }
  const paths = [];
  if (railing === 'both' || railing === 'inner') paths.push(innerPath);
  if (railing === 'both' || railing === 'outer') paths.push({ id: 'stairs-rail-outer', points: outerPoints });
  let railingApi = null;
  if (paths.length) {
    railingApi = createRailing(paths, {
      materials: { railTop: mats.railTop, rail: mats.rail },
      idPrefix: 'stairs',
      transform: { position, yaw }
    });
    for (const child of [...railingApi.group.children]) group.add(child);
    colliders.push(...railingApi.colliders);
  }

  return {
    group, colliders,
    plan: {
      ...plan, lowerSteps, upperSteps, lowerRun, upperRun, lowerHeight,
      landing: { minX: lowerRun, maxX: lowerRun + width, minZ: -width / 2, maxZ: width / 2, topY: baseY + lowerHeight },
      turn, width
    },
    steps: stepList, slope: plan.slope, topY: baseY + height, railing: railingApi,
    dispose: makeDispose(group, mats.owned)
  };
}

export default function stairsPlugin() {
  return {
    id: 'stairs',
    setup(context) {
      // 自分と参加者の両方に階段の動きを付ける。勾配は移動側が測った
      // slope（参加者は届いた action.slope、なければ位置から推定した値）
      context?.hooks?.filter('player:pose-context', (pose) => ({
        ...pose,
        gaitModifier: composeGaitModifier(pose.gaitModifier, pose.slope)
      }));
      context?.hooks?.filter('player:remote-pose-context', (pose, action) => ({
        ...pose,
        gaitModifier: composeGaitModifier(pose.gaitModifier, action?.slope ?? pose.slope)
      }));
      return {
        stairGaitModifier,
        planStairs,
        createStairs,
        createLStairs,
        createRailing,
        addStairs(parent, options) {
          const stairs = createStairs(options);
          parent.add(stairs.group);
          return stairs;
        },
        addLStairs(parent, options) {
          const stairs = createLStairs(options);
          parent.add(stairs.group);
          return stairs;
        }
      };
    }
  };
}
