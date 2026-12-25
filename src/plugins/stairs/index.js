import * as THREE from 'three';

// 階段プラグイン。段高は歩いて上れる上限（12cm）以下に自動で刻む。
//   const stairs = host.plugins.get('stairs');
//   const s = stairs.addStairs(roomGroup, { height: 2.8, width: 1, position: [3.4, 0, 3.4] });
//   colliders.push(...s.colliders);
// position は最下段の手前端の中心。yaw=0 で -Z 方向へ上る。
// 段の topY コライダーが移動側の勾配計算に渡り、姿勢側（pose の slope）で
// 足の振り上げと前傾が段の急さに合わせて変わる（階段アニメーション）。
export const MAX_STEP_HEIGHT = 0.12;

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

export function createStairs({
  height, steps, tread = 0.28, width = 1, position = [0, 0, 0], yaw = 0,
  railing = 'both', color = 0x73503b, treadColor = 0x312721, railColor = 0xc6a36a,
  materials = {}
} = {}) {
  if (!Number.isFinite(width) || width < 0.4)
    throw new Error(`addStairs: width は0.4m以上で指定してください（受け取った値: ${width}）`);
  if (!['both', 'left', 'right', false].includes(railing))
    throw new Error(`addStairs: railing は 'both' / 'left' / 'right' / false で指定してください（受け取った値: ${railing}）`);
  const plan = planStairs({ height, steps, tread });
  const mat = (key, fallback) => materials[key]
    ?? new THREE.MeshStandardMaterial({ color: fallback, roughness: 0.75 });
  const bodyMat = mat('body', color), treadMat = mat('tread', treadColor), railMat = mat('rail', railColor);
  const group = new THREE.Group();
  group.position.set(position[0], position[1] ?? 0, position[2]);
  group.rotation.y = yaw;
  const baseY = position[1] ?? 0;
  const colliders = [];
  const stepList = [];
  for (let i = 0; i < plan.steps; i++) {
    const topY = (i + 1) * plan.stepHeight;
    const cz = -tread / 2 - i * tread;
    const step = new THREE.Mesh(new THREE.BoxGeometry(width, topY, tread), bodyMat);
    step.position.set(0, topY / 2, cz);
    step.castShadow = step.receiveShadow = true;
    group.add(step);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(width, 0.024, tread), treadMat);
    cap.position.set(0, topY - 0.012, cz);
    cap.receiveShadow = true;
    group.add(cap);
    stepList.push({ index: i, topY: baseY + topY, centerZ: cz });
    colliders.push(rectCollider(`stairs-step-${i}`, 0, cz, width, tread, position, yaw,
      { topY: baseY + topY }));
  }
  const sides = railing === 'both' ? [-1, 1] : railing === 'left' ? [-1] : railing === 'right' ? [1] : [];
  for (const side of sides) {
    const x = side * width / 2;
    const railLen = Math.hypot(height, plan.run) + 0.3;
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, railLen, 12), railMat);
    rail.position.set(x, height / 2 + 0.95, -plan.run / 2);
    rail.rotation.x = Math.PI / 2 - Math.atan2(height, plan.run);
    rail.castShadow = true;
    group.add(rail);
    for (let i = 0; i < plan.steps; i += 2) {
      const topY = (i + 1) * plan.stepHeight;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.9, 8), railMat);
      post.position.set(x, topY + 0.45, -tread / 2 - i * tread);
      group.add(post);
    }
    for (let i = 0; i < plan.steps; i += 4) {
      const seg = stepList.slice(i, i + 4);
      colliders.push(rectCollider(`stairs-rail-${side < 0 ? 'left' : 'right'}-${i / 4}`,
        x, -tread / 2 - (i + seg.length / 2 - 0.5) * tread, 0.08, seg.length * tread,
        position, yaw,
        { minY: seg[0].topY - plan.stepHeight, topY: seg.at(-1).topY + 0.95 }));
    }
  }
  return { group, colliders, plan, steps: stepList, slope: plan.slope, topY: baseY + height };
}

export default function stairsPlugin() {
  return {
    id: 'stairs',
    setup() {
      return {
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
