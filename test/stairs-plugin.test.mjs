import assert from 'node:assert/strict';
import test from 'node:test';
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
  assert.ok(s.group.children.length > 24);
  assert.ok(s.slope > 0.3 && s.slope < 0.5);
});

test('stairs plugin addStairs attaches to parent', () => {
  const api = stairsPlugin().setup({});
  const parent = { children: [], add(g) { this.children.push(g); } };
  const s = api.addStairs(parent, { height: 1.2, railing: false });
  assert.equal(parent.children[0], s.group);
  assert.equal(s.plan.steps, 10);
});
