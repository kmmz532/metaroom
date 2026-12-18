import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { overlapsBoxXZ, resolveBoxXZ, withinBoundsXZ } from '../src/player/collision.js';
import { createMovement } from '../src/player/movement.js';
import { createSitState, createSitting } from '../src/player/sitting.js';
import { createHooks } from '../src/plugins.js';

function setup({ colliders = [], canStandFromProne, sneakHeld = () => false, hooks = createHooks() } = {}) {
  const player = new THREE.Group();
  let asked = 0;
  const movement = createMovement({
    player,
    radius: 0.25,
    world: {
      ceiling: 3,
      clampToArea: () => true,
      colliders: () => {
        asked++;
        return colliders;
      },
      supports: () => []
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
