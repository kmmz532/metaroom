import assert from 'node:assert/strict';
import test from 'node:test';
import { createGait, legAngles } from '../src/avatar/pose.js';
import stairsPlugin, { slopeAmount, stairGaitModifier } from '../src/plugins/stairs/index.js';
import { createCharacter, worldMove } from '../src/player/character.js';

const casinoSlope = 0.118 / 0.3; // カジノの階段: 1段約11.8cm・踏み面30cm

test('上りでは遊脚期の股関節と膝の振り上げが勾配で大きくなる', () => {
  const flat = legAngles(0.72, 0, 0);
  const gentle = legAngles(0.72, 0, 0, stairGaitModifier(casinoSlope / 2).leg(0.72));
  const casino = legAngles(0.72, 0, 0, stairGaitModifier(casinoSlope).leg(0.72));
  assert.ok(gentle.knee > flat.knee && casino.knee > gentle.knee);
  assert.ok(casino.hip > flat.hip);
  // 着地の瞬間は平地と同じに戻る
  assert.deepEqual(legAngles(0, 0, 0, stairGaitModifier(casinoSlope).leg(0)), legAngles(0, 0, 0));
});

test('下りでは立脚期に膝を曲げ、上りとは違う動きになる', () => {
  const flat = legAngles(0.25, 0, 0);
  const down = legAngles(0.25, 0, 0, stairGaitModifier(-casinoSlope).leg(0.25));
  const up = legAngles(0.25, 0, 0, stairGaitModifier(casinoSlope).leg(0.25));
  assert.ok(down.knee > flat.knee);
  assert.deepEqual(up, flat); // 上りの振り上げは遊脚期だけ
  assert.ok(slopeAmount(casinoSlope) > 0.6 && slopeAmount(0) === 0);
});

test('勾配は滑らかに追い、止まると平地へ戻る', () => {
  const gait = createGait();
  gait.advance(1 / 60, 2.15, casinoSlope);
  assert.ok(gait.state.slope > 0 && gait.state.slope < casinoSlope);
  for (let i = 0; i < 120; i++) gait.advance(1 / 60, 2.15, casinoSlope);
  assert.ok(Math.abs(gait.state.slope - casinoSlope) < 0.01);
  for (let i = 0; i < 120; i++) gait.blend(1 / 60, false, 0);
  assert.ok(Math.abs(gait.state.slope) < 0.01);
});

test('遠隔のアバターは位置の上下から勾配を推定する', () => {
  const remote = createCharacter();
  const pose = [0, 0, 0, 0, 1, 0, 0, 0];
  remote.receive({ p: [0, 0, 0, 0], pose, action: {}, time: 0 });
  for (let i = 1; i <= 10; i++) {
    remote.receive({ p: [i * 0.3, i * 0.118, 0, 0], pose, action: {}, time: i * 140 });
    for (let j = 0; j < 8; j++) remote.follow(1 / 60);
  }
  assert.ok(remote.action().slope > 0.2, `slope=${remote.action().slope}`);
});

test('階段を上り下りすると移動から勾配が姿勢へ渡る', () => {
  const rise = 3.9 / 33;
  const tread = 0.3;
  const steps = Array.from({ length: 33 }, (_, i) => ({
    minX: -5, maxX: 5, minZ: i * tread - 0.08, maxZ: (i + 1) * tread + 0.08,
    minY: i * rise, topY: (i + 1) * rise, height: (i + 1) * rise
  }));
  const all = [
    { minX: -5, maxX: 5, minZ: -5, maxZ: 0, topY: 0, height: 0 },
    ...steps,
    { minX: -5, maxX: 5, minZ: 33 * tread, maxZ: 33 * tread + 5, topY: 3.9, height: 3.9 }
  ];
  const character = createCharacter({
    movement: { world: { ceiling: 10, clampToRoom: () => true, colliders: () => all, supports: () => all } }
  });
  character.actor.position.set(0, 0, -0.5);
  let peak = 0;
  for (let i = 0; i < 60 * 10 && character.actor.position.z < 33 * tread; i++) {
    character.animate(1 / 60, character.step(1 / 60, worldMove(0, 1, { speed: 2.15 })));
    peak = Math.max(peak, character.gait.state.slope);
  }
  assert.ok(peak > 0.2, `up slope=${peak}`);
  let trough = 0;
  for (let i = 0; i < 60 * 10 && character.actor.position.z > 0; i++) {
    character.animate(1 / 60, character.step(1 / 60, worldMove(0, -1, { speed: 2.15 })));
    trough = Math.min(trough, character.gait.state.slope);
  }
  assert.ok(trough < -0.2, `down slope=${trough}`);
});

test('stairsプラグインが pose-context へ階段の gaitModifier を足す', () => {
  const filters = {};
  const api = stairsPlugin().setup({ hooks: { filter: (name, fn) => { filters[name] = fn; } } });
  assert.equal(typeof api.stairGaitModifier, 'function');
  const local = filters['player:pose-context']({ slope: casinoSlope });
  assert.ok(local.gaitModifier.leg(0.72).knee > 0);
  assert.ok(local.gaitModifier.lean > 0);
  const remote = filters['player:remote-pose-context']({}, { slope: -casinoSlope });
  assert.ok(remote.gaitModifier.leg(0.25).knee > 0);
  assert.ok(remote.gaitModifier.lean < 0);
  // 平地では何も足さない（プラグイン無しと同じ歩行）
  assert.equal(filters['player:pose-context']({ slope: 0 }).gaitModifier, undefined);
});
