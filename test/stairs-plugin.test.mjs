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
