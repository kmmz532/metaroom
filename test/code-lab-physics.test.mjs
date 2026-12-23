import test from 'node:test';
import assert from 'node:assert/strict';
import { createCodeLabPhysics } from '../src/plugins/code-lab/physics.js';

const clampNumber = (value, min, max, label) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) throw new Error(label + ' is out of range');
  return number;
};

function mesh(x = 0, y = 1, z = 0) {
  return {
    position: { x, y, z },
    rotation: { z: 0 },
    scale: { x: 1 }
  };
}

function body(overrides = {}) {
  return {
    kind: 'box', vx: 0, vy: 0, vz: 0, spin: 0, sleeping: false,
    mass: 1, gravity: 1, restitution: 0.25, friction: 0.4,
    enabled: true, force: { x: 0, y: 0, z: 0 }, ...overrides
  };
}

test('物理処理は重力を適用し、停止中は再計算しない', () => {
  let invalidations = 0;
  const physics = createCodeLabPhysics({ clampNumber, invalidate: () => invalidations++ });
  const object = mesh();
  physics.bodies.set(object, body());
  physics.stepPhysics(0.05);
  assert.ok(object.position.y < 1);
  assert.equal(invalidations, 1);
  physics.bodies.get(object).sleeping = true;
  physics.stepPhysics(0.05);
  assert.equal(invalidations, 1);
});

test('物理処理は無効・固定ボディと不正なdtを安全に扱う', () => {
  const physics = createCodeLabPhysics({ clampNumber, invalidate() {} });
  const fixed = mesh();
  physics.bodies.set(fixed, body({ mass: 0 }));
  const disabled = mesh(1);
  physics.bodies.set(disabled, body({ enabled: false }));
  physics.stepPhysics(0.05);
  assert.equal(fixed.position.y, 1);
  assert.equal(disabled.position.y, 1);
  physics.stepPhysics(-1);
  physics.stepPhysics(Number.NaN);
  physics.stepPhysics(Number.POSITIVE_INFINITY);
  assert.equal(fixed.position.y, 1);
});

test('物理ベクトルの値域を検証する', () => {
  const physics = createCodeLabPhysics({ clampNumber, invalidate() {} });
  assert.deepEqual(physics.vectorValue({ x: 1, y: -2, z: 3 }), { x: 1, y: -2, z: 3 });
  assert.throws(() => physics.vectorValue({ x: 1001 }), /out of range/);
});


test('物理処理は静止したボディを支えとして再利用する', () => {
  const physics = createCodeLabPhysics({ clampNumber, invalidate() {} });
  const support = mesh(0, 0.5);
  const falling = mesh(0, 1);
  physics.bodies.set(support, body({ mass: 0 }));
  physics.bodies.set(falling, body());
  physics.stepPhysics(0.05);
  assert.ok(Math.abs(falling.position.y - 1.15) < 1e-9);
});
