import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { coversXZ, overlapsBoxXZ, resolveBoxXZ, resolveSphere, withinBoundsXZ } from '../src/physics/collision.js';
import { createMovement } from '../src/player/movement.js';
import { createSitState, createSitting } from '../src/player/sitting.js';
import { createHooks } from '../src/plugins.js';

function setup({ colliders = [], supports = [], canStandFromProne, sneakHeld = () => false, hooks = createHooks() } = {}) {
  const player = new THREE.Group();
  let asked = 0;
  const movement = createMovement({
    player,
    radius: 0.25,
    world: {
      ceiling: 3,
      clampToRoom: () => true,
      colliders: () => {
        asked++;
        return colliders;
      },
      supports: () => supports
    },
    avatarHeight: () => 1.6,
    view: { firstPerson: () => false, secondPerson: () => false, yaw: () => 0 },
    input: { sprintHeld: () => false, setSprintHeld() {}, sneakHeld, showCrouch() {}, showProne() {} },
    sitting: { state: { active: false, phase: 'none' }, standUp() {} },
    canChangePosture: () => true,
    canLieDown: () => true,
    canStandFromProne,
    advanceGait() {},
    playFootstep() {},
    showToast() {},
    t: (key) => key,
    hooks,
    controllers: { values: () => [] }
  });
  return { player, movement, asked: () => asked };
}

test('箱にめり込んだ位置は、めり込みの最も浅い方へ押し戻す', () => {
  const { movement } = setup({ colliders: [{ minX: 1, maxX: 2, minZ: -1, maxZ: 1, topY: 0.7 }] });
  const at = (x, z, footY) => {
    const pos = new THREE.Vector3(x, 0, z);
    movement.resolveCollisions(pos, footY);
    return [pos.x, pos.z];
  };
  assert.deepEqual(at(0.9, 0), [0.75, 0]);
  assert.deepEqual(at(2.1, 0), [2.25, 0]);
  assert.deepEqual(at(1.5, -0.9), [1.5, -1.25]);
  assert.deepEqual(at(1.5, 0.9), [1.5, 1.25]);
  // 触れているだけ・離れている・上に乗っているときは動かさない
  assert.deepEqual(at(0.75, 0), [0.75, 0]);
  assert.deepEqual(at(0, 0), [0, 0]);
  assert.deepEqual(at(1.5, 0, 0.7), [1.5, 0]);
});

test('うつ伏せから起きられない間は、ジャンプもしない', () => {
  let canStand = false;
  const { movement } = setup({ canStandFromProne: () => canStand });
  movement.toggleProne();
  movement.updateCrouchJump(1);
  assert.equal(movement.isProne(), true);
  movement.startJump();
  assert.equal(movement.jump.active, false);
  assert.equal(movement.isProne(), true);
  canStand = true;
  movement.startJump();
  movement.updateCrouchJump(1);
  assert.equal(movement.isProne(), false);
  assert.equal(movement.jump.active, false);
});

test('うつ伏せの移動で当たり判定の一覧を求めるのは、1フレームに1回だけ', () => {
  const { movement, player, asked } = setup();
  movement.toggleProne();
  movement.updateCrouchJump(1);
  const before = asked();
  assert.equal(movement.updatePlayerMovement(0.1, { forward: 1, right: 0 }), true);
  assert.equal(asked() - before, 1);
  assert.notEqual(player.position.z, 0);
});

test('腰を下ろす途中で立つと、その高さから立ち上がる', () => {
  const actor = new THREE.Group();
  const state = createSitState();
  const sitting = createSitting({
    state,
    actor,
    seats: () => [],
    hipY: () => 0.8,
    movement: {
      jumping: () => false,
      isProne: () => false,
      leaveProne() {},
      resolveCollisions() {},
      advanceGait() {}
    },
    showToast() {},
    t: (key) => key
  });
  sitting.sitOnFloor();
  while (state.phase !== 'lower') sitting.update(0.01, false);
  for (let i = 0; i < 20; i++) sitting.update(0.01, false);
  const y = actor.position.y;
  assert.ok(y < 0);
  sitting.standUp();
  sitting.update(0, false);
  assert.ok(Math.abs(actor.position.y - y) < 1e-9);
  for (let i = 0; i < 200; i++) sitting.update(0.02, false);
  assert.equal(state.active, false);
  assert.equal(actor.position.y, 0);
});

test('low clearance retains crouch after key release, blocks jumps, and releases outside',()=>{
 const hooks=createHooks();let under=false,near=true,pressed=false;
 hooks.filter('player:low-clearance',v=>v||under);
 hooks.filter('player:crouch-depth',v=>v||near);
 const {movement}=setup({hooks,sneakHeld:()=>pressed});
 movement.updateCrouchJump(1);assert.equal(movement.state.crouchBlend,0);
 pressed=true;movement.updateCrouchJump(1);assert.ok(movement.state.deepCrouchBlend>.95);
 under=true;pressed=false;movement.updateCrouchJump(1);assert.ok(movement.state.deepCrouchBlend>.95);
 movement.startJump();assert.equal(movement.jump.active,false);
 under=false;near=false;movement.updateCrouchJump(1);assert.ok(movement.state.crouchBlend<.01&&movement.state.deepCrouchBlend<.01);
});

test('teleport reset clears prone, crouch and jump without moving the actor',()=>{
 const {movement,player}=setup();player.position.set(2,0,3);movement.toggleProne();movement.updateCrouchJump(1);movement.resetPosture();
 assert.equal(movement.isProne(),false);assert.equal(movement.state.proneBlend,0);
 movement.toggleDeepCrouch();movement.updateCrouchJump(1);movement.resetPosture();assert.equal(movement.state.deepCrouchBlend,0);
 movement.startJump();movement.resetPosture();assert.equal(movement.jump.active,false);assert.deepEqual(player.position.toArray(),[2,0,3]);
});

test('shared collision predicates agree with movement resolution at box edges', () => {
  const box = { minX: 0, maxX: 2, minZ: 0, maxZ: 2 };
  const radius = 0.25;
  for (const x of [-0.5, -0.25, -0.125, 1, 2.125, 2.25]) {
    for (const z of [-0.5, -0.25, 0.125, 1, 2.25]) {
      const pos = { x, z };
      const overlap = overlapsBoxXZ(pos, box, radius);
      assert.equal(resolveBoxXZ(pos, box, radius), overlap);
      assert.equal(overlapsBoxXZ(pos, box, radius), false);
    }
  }
  assert.equal(withinBoundsXZ({ x: 0, z: 2 }, box), true);
  assert.equal(withinBoundsXZ({ x: -0.01, z: 2 }, box), false);
});

test('低い段は歩いたまま上り下りし、高い段には上らない', () => {
  const low = { minX: -5, maxX: 5, minZ: 1, maxZ: 3, topY: 0.09 };
  const high = { minX: -5, maxX: 5, minZ: 6, maxZ: 7, topY: 0.3 };
  const { player, movement } = setup({ colliders: [low, high], supports: [low, high] });
  const walk = (until) => {
    for (let i = 0; i < 600 && player.position.z < until; i++) {
      movement.updatePlayerMovement(1 / 60, { forward: 1, right: 0 });
      movement.updateCrouchJump(1 / 60);
      assert.equal(movement.jump.active, false);
    }
  };
  walk(2);
  assert.equal(player.position.y, 0.09);
  walk(5);
  assert.equal(player.position.y, 0);
  walk(8);
  assert.ok(Math.abs(player.position.z - 5.75) < 1e-6);
});

test('階段は歩行・走行の速さのまま上り下りでき、持ち上げ遅れで止まらない', () => {
  // カジノの階段と同じ寸法（33段・1段約11.8cm・踏み面30cm）
  const rise = 3.9 / 33;
  const tread = 0.3;
  const steps = Array.from({ length: 33 }, (_, i) => ({
    minX: -5, maxX: 5,
    minZ: i * tread - 0.08, maxZ: (i + 1) * tread + 0.08,
    minY: i * rise, topY: (i + 1) * rise, height: (i + 1) * rise
  }));
  const landing = { minX: -5, maxX: 5, minZ: 33 * tread, maxZ: 33 * tread + 5, topY: 3.9, height: 3.9 };
  const ground = { minX: -5, maxX: 5, minZ: -5, maxZ: 0, topY: 0, height: 0 };
  const all = [ground, ...steps, landing];
  const traverse = (speed, forward) => {
    const { player, movement } = setup({ colliders: all, supports: all });
    player.position.set(0, forward > 0 ? 0 : 3.9, forward > 0 ? -0.5 : 33 * tread + 0.5);
    const done = () => (forward > 0 ? player.position.z >= 33 * tread + 0.5 : player.position.z <= -0.5);
    let frames = 0;
    while (!done() && frames < 60 * 30) {
      movement.updateCrouchJump(1 / 60);
      movement.updatePlayerMovement(1 / 60, { forward, right: 0, speed });
      assert.equal(movement.jump.active, false);
      frames++;
    }
    assert.ok(done(), `speed=${speed} forward=${forward} z=${player.position.z}`);
    assert.ok(Math.abs(player.position.y - (forward > 0 ? 3.9 : 0)) < 1e-6);
    return frames / 60;
  };
  for (const speed of [2.15, 4.2]) {
    const ideal = (33 * tread + 1) / speed;
    // 平らな床を同じ距離進む時間とほぼ同じで上り下りできる（以前は歩行で約1.4倍、走行で約2.2倍かかった）
    assert.ok(traverse(speed, 1) < ideal * 1.15, `up speed=${speed}`);
    assert.ok(traverse(speed, -1) < ideal * 1.15, `down speed=${speed}`);
  }
});

test('縁だけの円は、内側と外側のどちらからも縁で止まる', () => {
  const rim = { minX: -1.75, maxX: 1.75, minZ: -1.75, maxZ: 1.75, round: true, inner: 1.5 };
  const pushed = (x) => {
    const pos = { x, z: 0 };
    return resolveBoxXZ(pos, rim, 0.25) && pos.x;
  };
  assert.equal(pushed(0), false);
  assert.ok(Math.abs(pushed(1.4) - 1.25) < 1e-6);
  assert.ok(Math.abs(pushed(1.8) - 2) < 1e-6);
  assert.equal(coversXZ({ x: 0, z: 0 }, rim), false);
  assert.equal(coversXZ({ x: 1.6, z: 0 }, rim), true);
  const inside = { x: 1.45, y: 0.3, z: 0 };
  assert.ok(resolveSphere(inside, 0.11, { ...rim, height: 0.46 }).x < 0);
  assert.ok(Math.abs(inside.x - 1.39) < 1e-6);
});

test('地下では、床が見つからない間も地上へ飛ばず、今の高さにとどまる', () => {
  const supports = [];
  const { movement, player } = setup({ supports });
  player.position.set(0, -9, 0);
  for (let i = 0; i < 5; i++) movement.updateCrouchJump(0.05);
  assert.equal(player.position.y, -9);
  // 地上では、これまでどおり高さ0へ下りる
  player.position.y = 1;
  for (let i = 0; i < 40; i++) movement.updateCrouchJump(0.05);
  assert.equal(player.position.y, 0);
});
