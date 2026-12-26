import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import stairsPlugin, { createStairs, planStairs } from '../src/plugins/stairs/index.js';

test('planStairs auto-steps within climbable height', () => {
  const plan = planStairs({ height: 2.8 });
  assert.equal(plan.steps, 24);
  assert.ok(plan.stepHeight <= 0.12);
  assert.throws(() => planStairs({ height: 2.8, steps: 10 }), /24以上/);
  assert.throws(() => planStairs({ height: 0 }), /height/);
  assert.throws(() => planStairs({ height: 1, tread: 0.1 }), /tread/);
});

test('createStairs builds steps, railing and colliders', () => {
  const s = createStairs({ height: 2.8, width: 0.96, position: [3.42, 0, 3.36], railing: 'left' });
  assert.equal(s.steps.length, 24);
  assert.ok(Math.abs(s.topY - 2.8) < 1e-9);
  const stepColliders = s.colliders.filter((c) => c.id.startsWith('stairs-step-'));
  assert.equal(stepColliders.length, 24);
  assert.ok(Math.abs(stepColliders.at(-1).topY - 2.8) < 1e-9);
  assert.ok(s.colliders.some((c) => c.id.startsWith('stairs-rail-left')));
  assert.ok(!s.colliders.some((c) => c.id.startsWith('stairs-rail-right')));
  assert.ok(s.group.children.length <= 8, `static stair meshes should be batched, got ${s.group.children.length}`);
  assert.ok(s.slope > 0.3 && s.slope < 0.5);
});


test('both handrails share one draw-call mesh and stairs can be disposed safely', () => {
  const parent = new THREE.Group();
  const s = createStairs({ height: 2.8, width: 1, railing: 'both', runner: true });
  parent.add(s.group);
  const rails = s.group.children.filter((c) => c.name === 'stairs-rails');
  assert.equal(rails.length, 1, 'left and right handrails share one mesh');
  assert.ok(s.group.children.length <= 7, `batched stairs should use at most 7 meshes, got ${s.group.children.length}`);
  const geometries = s.group.children.map((c) => c.geometry);
  const disposed = geometries.map(() => 0);
  geometries.forEach((geometry, index) => {
    const originalDispose = geometry.dispose.bind(geometry);
    geometry.dispose = () => { disposed[index]++; originalDispose(); };
  });
  s.dispose();
  assert.equal(s.group.parent, null);
  assert.ok(disposed.every((count) => count === 1), 'each merged geometry is disposed exactly once');
  assert.doesNotThrow(() => s.dispose(), 'dispose is idempotent');
});

test('stairs plugin addStairs attaches to parent', () => {
  const api = stairsPlugin().setup({});
  const parent = { children: [], add(g) { this.children.push(g); } };
  const s = api.addStairs(parent, { height: 1.2, railing: false });
  assert.equal(parent.children[0], s.group);
  assert.equal(s.plan.steps, 10);
});

test('handrail rises toward -Z, matching the stair slope', () => {
  const s = createStairs({ height: 2.8, width: 0.96, railing: 'left', runner: true });
  const rail = s.group.children.find((c) => c.name === 'stairs-rails');
  assert.ok(rail, 'rail mesh exists');
  // 円柱の長軸Yを回転させた向き: 上り側（-Z）が高くなければならない
  const angle = rail.userData.slopeAngle;
  const axis = { y: Math.sin(angle), z: -Math.cos(angle) };
  assert.ok(axis.y > 0, `rail axis should point up, got y=${axis.y}`);
  assert.ok(axis.z < 0, `rail axis should point toward -Z (uphill), got z=${axis.z}`);
  assert.ok(Math.abs(axis.y / -axis.z - s.slope) < 1e-9, 'rail slope matches stair slope');
  const stringer = s.group.children.find((c) => c.name === 'stairs-stringer');
  assert.ok(stringer && stringer.userData.slopeAngle > 0, 'stringer tilts uphill toward -Z');
  assert.ok(s.group.children.some((c) => c.name === 'stairs-runner'), 'runner strips exist');
  assert.ok(s.group.children.some((c) => c.name === 'stairs-nosing'), 'nosing exists');
});

test('handrail ends flush with the stair run and has no finials', () => {
  const s = createStairs({ height: 2.8, width: 0.96, railing: 'left', runner: true });
  assert.ok(!s.group.children.some((c) => c.name === 'stairs-rail-ends'), 'no finial spheres');
  for (const name of ['stairs-rails', 'stairs-rail-posts']) {
    const mesh = s.group.children.find((c) => c.name === name);
    assert.ok(mesh, `${name} exists`);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    // 勾配長ちょうど: 手前端 z=0 と上端 z=-run の外へは断面分しか出ない
    assert.ok(box.max.z <= 0.03, `${name} protrudes past the bottom step: maxZ=${box.max.z}`);
    assert.ok(box.min.z >= -s.plan.run - 0.03, `${name} protrudes past the top step: minZ=${box.min.z}`);
    assert.ok(box.max.y <= 2.8 + 0.95 + 0.03, `${name} top end above landing rail height: maxY=${box.max.y}`);
  }
});

test('createLStairs builds lower flight, landing and upper flight with continuous rails', async () => {
  const { createLStairs, RAIL_HEIGHT } = await import('../src/plugins/stairs/index.js');
  const s = createLStairs({
    height: 2.8, steps: 26, lowerSteps: 6, tread: 0.26, width: 1.2,
    position: [1.14, 0, 2.96], upperOuterRail: false, runner: true
  });
  assert.equal(s.steps.length, 26);
  assert.equal(s.steps.filter((step) => step.flight === 'lower').length, 6);
  assert.equal(s.steps.filter((step) => step.flight === 'upper').length, 20);
  assert.ok(Math.abs(s.plan.lowerHeight - 6 * 2.8 / 26) < 1e-9);
  assert.ok(Math.abs(s.topY - 2.8) < 1e-9);
  const landing = s.colliders.find((c) => c.id === 'stairs-landing');
  assert.ok(landing && Math.abs(landing.topY - s.plan.lowerHeight) < 1e-9);
  assert.ok(Math.abs(landing.minX - 2.7) < 1e-9 && Math.abs(landing.maxX - 3.9) < 1e-9);
  assert.ok(Math.abs(landing.minZ - 2.36) < 1e-9 && Math.abs(landing.maxZ - 3.56) < 1e-9);

  // 内側手すり: 入口親柱 → 踊り場北西角 → 上端まで一続きで、高さは段鼻線+0.95m
  const inner = s.railing.paths.find((p) => p.id === 'stairs-rail-inner');
  assert.deepEqual(
    inner.points.map((p) => [p.x, p.z]),
    [[0, -0.6], [1.56, -0.6], [1.56, -5.8]]);
  for (const point of inner.points)
    assert.ok(Math.abs(point.railY - point.y - RAIL_HEIGHT) < 1e-9);
  // 区間の接続点で上桟が途切れない（前区間の終点＝次区間の始点、親柱分だけ短縮）
  for (let i = 1; i < inner.segments.length; i++) {
    const prev = inner.segments[i - 1], next = inner.segments[i];
    assert.equal(prev.to, next.from);
    const gap = Math.hypot(next.railFrom.x - prev.railTo.x, next.railFrom.z - prev.railTo.z);
    assert.ok(gap < 0.1, `rail gap at corner: ${gap}`);
  }
  // 上桟が経路の端を超えて突き出さない
  const top = inner.segments.at(-1);
  assert.ok(top.railTo.z >= -5.8 - 1e-9 && Math.abs(top.railTo.y - 3.75) < 1e-9);
  // 外側は下段南側→踊り場南縁で終わり、上段の壁側には手すりがない
  const outer = s.railing.paths.find((p) => p.id === 'stairs-rail-outer');
  assert.equal(outer.points.length, 3);
  assert.ok(!s.colliders.some((c) => c.id.startsWith('stairs-rail-outer-1-') && c.minY > 1),
    'no upper outer rail collider');
  // 縦棒の下端は段鼻線・踊り場面の上にあり、上端は上桟下面へ届く
  for (const b of s.railing.balusters) {
    assert.ok(Math.abs(b.topY - b.baseY - (RAIL_HEIGHT - 0.02)) < 1e-9);
    assert.ok(b.baseY >= -1e-9 && b.baseY <= 2.8 + 1e-9);
  }
  assert.ok(s.group.children.some((c) => c.name === 'stairs-panel-trim'), 'side paneling exists');
  s.dispose();
});

test('createLStairs rejects bad turn and step split with reasons', async () => {
  const { createLStairs } = await import('../src/plugins/stairs/index.js');
  assert.throws(() => createLStairs({ height: 2.8, steps: 26, lowerSteps: 26 }), /lowerSteps/);
  assert.throws(() => createLStairs({ height: 2.8, steps: 26, lowerSteps: 0 }), /lowerSteps/);
  assert.throws(() => createLStairs({ height: 2.8, steps: 26, lowerSteps: 6, turn: 'back' }), /turn/);
  assert.throws(() => createLStairs({ height: 2.8, steps: 26, lowerSteps: 6, railing: 'left' }), /railing/);
  // 右曲がりは上段が+Zへ伸びる
  const s = createLStairs({ height: 2.8, steps: 26, lowerSteps: 6, tread: 0.26, width: 1.2, turn: 'right' });
  const inner = s.railing.paths.find((p) => p.id === 'stairs-rail-inner');
  assert.ok(inner.points.at(-1).z > 0);
  s.dispose();
});

test('createRailing joins slope, diagonal and horizontal runs at posts', async () => {
  const { createRailing, RAIL_HEIGHT } = await import('../src/plugins/stairs/index.js');
  const r = createRailing([{
    id: 'test-rail',
    points: [
      { x: 2.7, y: 2.8, z: -2.8, post: true },
      { x: 2.3, y: 2.8, z: -2.4, post: true },
      { x: -4, y: 2.8, z: -2.4, post: false }
    ]
  }], { idPrefix: 'test', curb: true });
  const [path] = r.paths;
  assert.equal(path.segments.length, 2);
  for (const segment of path.segments) {
    assert.ok(Math.abs(segment.railFrom.y - 2.8 - RAIL_HEIGHT) < 1e-9);
    assert.ok(Math.abs(segment.railTo.y - 2.8 - RAIL_HEIGHT) < 1e-9);
  }
  // 斜め区間のコライダーはポリゴンで、面取りの縁に沿う
  const diagonal = r.colliders.find((c) => c.id === 'test-rail-0-0');
  assert.ok(diagonal?.polygon?.length === 4);
  assert.equal(diagonal.minY, 2.8);
  assert.ok(Math.abs(diagonal.topY - 3.75) < 1e-9);
  for (const b of r.balusters) assert.equal(b.baseY, 2.8);
  assert.throws(() => createRailing([[{ x: 0, y: 0, z: 0 }]]), /2点以上/);
  r.dispose();
});

test('runner UV runs continuously along the path and wood UVs are metric', async () => {
  const { createLStairs } = await import('../src/plugins/stairs/index.js');
  const s = createLStairs({
    height: 2.8, steps: 26, lowerSteps: 6, tread: 0.26, width: 1.2,
    position: [1.14, 0, 2.96], runner: true
  });
  const mesh = (name) => s.group.children.find((c) => c.name === name);
  // ランナー: u は幅方向0〜1、v は入口からの経路距離（メートル）で
  // 下段・踊り場の曲がり・上段を通して単調に伸び、途切れない
  const runnerUv = mesh('stairs-runner').geometry.attributes.uv;
  let minV = Infinity, maxV = -Infinity;
  for (let i = 0; i < runnerUv.count; i++) {
    const u = runnerUv.getX(i), v = runnerUv.getY(i);
    assert.ok(u >= -1e-6 && u <= 1 + 1e-6, `runner u out of range: ${u}`);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  }
  const expected = 26 * (0.26 + 2.8 / 26) + 1.2; // 全段の踏み面+蹴上げ + 踊り場中心線
  assert.ok(minV < 0.01, `runner should start at the entry, minV=${minV}`);
  assert.ok(Math.abs(maxV - expected) < 0.05, `runner path length ${maxV} != ${expected}`);
  // 踏み面（段鼻）のUVは実寸: 上段の上面は幅1.22m分だけuが伸びる
  const nosing = mesh('stairs-nosing').geometry;
  const nUv = nosing.attributes.uv, nPos = nosing.attributes.position, nNor = nosing.attributes.normal;
  let topSpan = 0;
  for (let i = 0; i < nUv.count; i++) {
    if (nNor.getY(i) > 0.5 && nPos.getY(i) > 2.7)
      topSpan = Math.max(topSpan, nUv.getX(i));
  }
  assert.ok(topSpan > 3.8, `nosing u should be world metres, got max ${topSpan}`);
  s.dispose();
});
