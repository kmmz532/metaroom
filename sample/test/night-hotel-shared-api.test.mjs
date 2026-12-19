import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as api from '../plugins/night-hotel/api/index.js';

test('stamina is isolated per game and may use a registered game-specific action id', () => {
  const hotel = api.createStamina();
  const other = api.createStamina({ actionId: 'other-exhaustion' });
  other.fright();
  assert.equal(other.action.id, 'other-exhaustion');
  assert.equal(hotel.value, 100);
  assert.equal(hotel.action, null);
  hotel.fright();
  assert.equal(hotel.action.id, api.EXHAUSTION_ACTION);
  assert.equal(hotel.exhausted, api.EXHAUSTION_SECONDS);
});
test('failure timeline is independent of a world and respects reduced motion', () => {
  assert.equal(api.failureFrame(0).stage, 'attack');
  assert.equal(api.failureFrame(3.4).ready, true);
  assert.equal(api.failureFrame(1.79, true).ready, false);
  assert.equal(api.failureFrame(1.8, true).ready, true);
});
test('an interaction requires a nearby unobstructed target', () => {
  const at = { x: 0, z: 0 };
  const target = { x: 1, z: 0 };
  const wall = { minX: .45, maxX: .55, minZ: -.4, maxZ: .4 };
  assert.equal(api.shortApproach(at, target, 1.45), true);
  assert.equal(api.clearApproach(at, target, [wall]), false);
  assert.equal(api.clearApproach(at, target, []), true);
  assert.equal(api.shortApproach(at, { x: 2, z: 0 }, 1.45), false);
});

test('a sound is quieter with distance and heard from the side it is on', () => {
  const here = { x: 0, z: 0 };
  assert.equal(api.hearFrom(here, 0, { x: 0, z: 4 }).gain, 0.5);
  assert.ok(api.hearFrom(here, 0, { x: 0, z: 8 }).gain < 0.5);
  // Looking along +Z, +X is on the left.
  assert.ok(api.hearFrom(here, 0, { x: 3, z: 0 }).pan < -0.8);
  assert.ok(api.hearFrom(here, Math.PI, { x: 3, z: 0 }).pan > 0.8);
});
test('an automatic walk reaches its target, and placing resets the pose and the view', () => {
  const calls = [];
  const player = {
    group: new THREE.Group(), emote: { id: null }, firstPerson: () => false,
    sitting: { reset: () => calls.push('sitting') }, gait: { advance() {} },
    movement: { resetPosture: () => calls.push('posture'), resolveCollisions: (p) => { if (p.x > 1) p.x = 1; } },
    view: { state: { yaw: 0 }, setYaw(yaw) { this.state.yaw = yaw; }, setPitch() {} }
  };
  const stage = api.createStageActor(player);
  stage.place({ x: 0, z: 0 }, 1);
  assert.deepEqual(calls, ['sitting', 'posture']);
  assert.equal(player.view.state.yaw, 1);
  let frames = 0;
  while (!stage.walkTo({ x: 0.9, z: 0 }, 1 / 60) && frames < 200) frames++;
  assert.ok(Math.abs(player.group.position.x - 0.9) < 0.015 && frames < 60);
  assert.equal(stage.approachClear({ x: 0, z: 0 }, { x: 0.9, z: 0 }), true);
  assert.equal(stage.approachClear({ x: 0, z: 0 }, { x: 1.5, z: 0 }), false);
});
test('a spectator follows the heading only in first person and keeps the own look', () => {
  const frames = [];
  const view = { state: { yaw: 0.2, pitch: 0.1, mode: 1 }, setYaw(v) { this.state.yaw = v; }, setPitch(v) { this.state.pitch = v; },
    update(frame) { const p = { x: 9, y: 9, z: 0 }; frame.clamp(p); frames.push([this.state.yaw, p]); } };
  const spectator = api.createSpectatorView({ view, photo: { state: { active: false } } });
  const target = { position: new THREE.Vector3(), avatarHeight: 1.6, heading: 2 };
  const options = { bounds: { minX: -1, maxX: 1, minZ: -1, maxZ: 1 }, ceiling: 2.6 };
  spectator.follow(target, options);
  view.state.mode = 2;
  spectator.follow(target, options);
  assert.deepEqual(frames, [[2, { x: 9, y: 2.6, z: 0 }], [0.2, { x: 0.88, y: 2.6, z: 0 }]]);
  assert.deepEqual([view.state.yaw, view.state.pitch], [0.2, 0.1]);
});
test('fear grows with the phase and is calmer with reduced motion', () => {
  assert.equal(api.fearLevel('safe'), 0);
  assert.ok(api.fearLevel('waiting') < api.fearLevel('warning') && api.fearLevel('warning') < api.fearLevel('chase'));
  assert.deepEqual(api.fearPose(0, false), { tremor: 0, anxiousGaze: 0 });
  assert.equal(api.fearPose(1, true).tremor, 0);
});
