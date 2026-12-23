import test from 'node:test';
import assert from 'node:assert/strict';
import { createCodeLabAnimations } from '../plugins/code-lab/animations.js';

const clampNumber = (value, min, max, label) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) throw new Error(label + ' is out of range');
  return number;
};

function vector(x = 0, y = 0, z = 0) {
  return { x, y, z, set(a, b, c) { this.x = a; this.y = b; this.z = c; } };
}
function mesh() {
  return { position: vector(), rotation: vector(), scale: vector(1, 1, 1) };
}
function manager() {
  const objects = new Set();
  let invalidations = 0;
  const animations = createCodeLabAnimations({
    clampNumber,
    invalidate: () => invalidations++,
    hasObject: object => objects.has(object)
  });
  return { animations, objects, invalidations: () => invalidations };
}

test('アニメーションは位置・回転・スケールを補間して完了する', async () => {
  const m = manager(), object = mesh();
  m.objects.add(object);
  const body = { sleeping: false };
  const done = m.animations.animate(object, {
    position: { x: 2 }, rotation: { y: 180 }, scale: 2
  }, { duration: 1, easing: 'linear' }, body);
  assert.equal(body.sleeping, true);
  for (let i = 0; i < 5; i++) m.animations.update(0.1);
  assert.ok(Math.abs(object.position.x - 1) < 1e-7);
  assert.ok(Math.abs(object.rotation.y - Math.PI / 2) < 1e-8);
  assert.ok(Math.abs(object.scale.x - 1.5) < 1e-7);
  for (let i = 0; i < 5; i++) m.animations.update(0.1);
  await done;
  assert.equal(object.position.x, 2);
  assert.equal(m.animations.size, 0);
  assert.ok(m.invalidations() >= 2);
});

test('停止・置換・削除時にアニメーションPromiseを解決する', async () => {
  const m = manager(), object = mesh();
  m.objects.add(object);
  const first = m.animations.animate(object, { position: { x: 1 } });
  const second = m.animations.animate(object, { position: { x: 2 } });
  await first;
  assert.equal(m.animations.stop(object), true);
  await second;
  const third = m.animations.animate(object, { position: { x: 3 } });
  m.objects.delete(object);
  m.animations.update(0.016);
  await third;
  assert.equal(m.animations.size, 0);
});

test('不正なフレーム時間でアニメーション状態を壊さない', async () => {
  const m = manager(), object = mesh();
  m.objects.add(object);
  const done = m.animations.animate(object, { position: { x: 2 } }, { duration: 1, easing: 'linear' });
  m.animations.update(Number.NaN);
  assert.equal(object.position.x, 0);
  m.animations.update(0.1);
  assert.ok(Math.abs(object.position.x - 0.2) < 1e-7);
  m.animations.clear();
  await done;
});

test('ループ・往復と不正な設定を処理する', async () => {
  const m = manager(), object = mesh();
  m.objects.add(object);
  assert.throws(() => m.animations.animate(object, {}, { easing: 'unknown' }), /easing/);
  assert.throws(() => m.animations.animate(object, { scale: 0 }, {}), /out of range/);
  const done = m.animations.animate(object, { position: { x: 1 } }, { duration: 0.1, easing: 'linear', loop: true, yoyo: true });
  m.animations.update(0.1);
  assert.equal(object.position.x, 1);
  m.animations.update(0.1);
  assert.equal(object.position.x, 0);
  m.animations.clear(new Error('Execution stopped'));
  await assert.rejects(done, /Execution stopped/);
});
