import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 階段プラグイン。段高は歩いて上れる上限（12cm）以下に自動で刻む。
//   const stairs = host.plugins.get('stairs');
//   const s = stairs.addStairs(roomGroup, { height: 2.8, width: 1, position: [3.4, 0, 3.4] });
//   colliders.push(...s.colliders);
// position は最下段の手前端の中心。yaw=0 で -Z 方向へ上る。
// 階段アニメーションもこのプラグインが持つ。移動側が測る地面の勾配
// （pose context の slope）を受けて、足の振り上げと前傾を段の急さに
// 合わせる gaitModifier を player:pose-context / player:remote-pose-context
// へ足す。プラグインを外すと階段の動きは付かず、平地の歩行になる。
export const MAX_STEP_HEIGHT = 0.12;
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

// 複数の静的パーツをローカル座標で1つのBufferGeometryへまとめる。
// 階段は完成後に動かないため、段ごとのMeshをGPUへ送らず、材質・役割ごとに描画する。
function addMergedParts(group, parts, material, name, { castShadow = false, receiveShadow = false } = {}) {
  if (!parts.length) return null;
  const geometries = parts.map(({ geometry, position, rotation = [0, 0, 0] }) => {
    const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation));
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...position),
      quaternion,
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
  const ownedMaterials = new Set();
  const mat = (key, fallback) => {
    if (materials[key]) return materials[key];
    const created = new THREE.MeshStandardMaterial({ color: fallback, roughness: 0.75 });
    ownedMaterials.add(created);
    return created;
  };
  const bodyMat = mat('body', color), treadMat = mat('tread', treadColor), railMat = mat('rail', railColor);
  // 手すりの上桟は本体と同じ木、中桟と縦棒は rail 素材。materials.railTop で上桟だけ替えられる。
  const railTopMat = materials.railTop ?? bodyMat;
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
      position: [0, (topY - 0.024) / 2, cz]
    });
    // 段鼻（踏み面の手前端の張り出し）
    nosingParts.push({
      geometry: new THREE.BoxGeometry(width + 0.02, 0.024, tread + 0.035),
      position: [0, topY - 0.012, cz + 0.017]
    });
    if (runner) {
      const rw = Math.min(width * 0.58, width - 0.24);
      runnerParts.push({
        geometry: new THREE.BoxGeometry(rw, 0.008, tread + 0.02),
        position: [0, topY + 0.004, cz + 0.01]
      });
      runnerParts.push({
        geometry: new THREE.BoxGeometry(rw, plan.stepHeight, 0.008),
        position: [0, topY - plan.stepHeight / 2, cz + tread / 2 + 0.004]
      });
    }
    stepList.push({ index: i, topY: baseY + topY, centerZ: cz });
    // 歩行の支持高さは段ごとに必要。描画Meshとは独立して軽量な判定データを残す。
    colliders.push(rectCollider(`stairs-step-${i}`, 0, cz, width, tread, position, yaw,
      { topY: baseY + topY }));
  }
  addMergedParts(group, bodyParts, bodyMat, 'stairs-body', { castShadow: true, receiveShadow: true });
  addMergedParts(group, nosingParts, treadMat, 'stairs-nosing', { receiveShadow: true });
  if (runner) {
    const runnerMat = materials.runner ?? new THREE.MeshStandardMaterial({ color: 0x792b36, roughness: 0.95 });
    if (!materials.runner) ownedMaterials.add(runnerMat);
    addMergedParts(group, runnerParts, runnerMat, 'stairs-runner', { receiveShadow: true });
  }

  // 側板（ささら桁）を左右まとめて1 draw call にする。
  const slopeAngle = Math.atan2(height, plan.run);
  const stringerParts = [-1, 1].map((side) => ({
    geometry: new THREE.BoxGeometry(0.045, 0.3, Math.hypot(height, plan.run) + 0.1),
    position: [side * (width / 2 + 0.012), height / 2 - 0.06, -plan.run / 2],
    rotation: [slopeAngle, 0, 0]
  }));
  const stringerMesh = addMergedParts(group, stringerParts, bodyMat, 'stairs-stringer', { castShadow: true, receiveShadow: true });
  if (stringerMesh) stringerMesh.userData.slopeAngle = slopeAngle;

  const sides = railing === 'both' ? [-1, 1] : railing === 'left' ? [-1] : railing === 'right' ? [1] : [];
  // 手すりは木の矩形上桟＋中桟＋縦棒。長さは勾配長ちょうどで、階段の
  // 手前端（z=0）と上端（z=-run）から突き出さない。上端は踊り場側の
  // 手すりへそのまま繋げられる高さ（床+0.95m）で終わる。
  const railParts = [], metalParts = [];
  const railLen = Math.hypot(height, plan.run);
  for (const side of sides) {
    const x = side * width / 2;
    railParts.push({
      geometry: new THREE.BoxGeometry(0.1, 0.06, railLen),
      position: [x, height / 2 + 0.95, -plan.run / 2],
      rotation: [slopeAngle, 0, 0]
    });
    metalParts.push({
      geometry: new THREE.BoxGeometry(0.05, 0.03, railLen),
      position: [x, height / 2 + 0.5, -plan.run / 2],
      rotation: [slopeAngle, 0, 0]
    });
    // 縦棒は約0.42m間隔で、両端にも立てる。下端は段鼻の勾配線上、上端は上桟の下面まで。
    const spans = Math.max(1, Math.ceil(plan.run / 0.42));
    for (let i = 0; i <= spans; i++) {
      const d = (i / spans) * plan.run;
      const baseY = (d / plan.run) * height;
      const endPost = i === 0 || i === spans;
      metalParts.push({
        geometry: new THREE.CylinderGeometry(endPost ? 0.028 : 0.016, endPost ? 0.028 : 0.016, 0.92, 8),
        position: [x, baseY + 0.46, -d]
      });
    }
    for (let i = 0; i < plan.steps; i += 4) {
      const seg = stepList.slice(i, i + 4);
      colliders.push(rectCollider(`stairs-rail-${side < 0 ? 'left' : 'right'}-${i / 4}`,
        x, -tread / 2 - (i + seg.length / 2 - 0.5) * tread, 0.08, seg.length * tread,
        position, yaw,
        { minY: seg[0].topY - plan.stepHeight, topY: seg.at(-1).topY + 0.95 }));
    }
  }
  const railMesh = addMergedParts(group, railParts, railTopMat, 'stairs-rails', { castShadow: true });
  if (railMesh) railMesh.userData.slopeAngle = slopeAngle;
  addMergedParts(group, metalParts, railMat, 'stairs-rail-posts', { castShadow: true });
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    group.removeFromParent();
    group.traverse((object) => object.geometry?.dispose());
    for (const material of ownedMaterials) material.dispose();
    ownedMaterials.clear();
  };
  return { group, colliders, plan, steps: stepList, slope: plan.slope, topY: baseY + height, dispose };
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
        addStairs(parent, options) {
          const stairs = createStairs(options);
          parent.add(stairs.group);
          return stairs;
        }
      };
    }
  };
}
