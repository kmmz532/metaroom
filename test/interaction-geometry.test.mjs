import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createHooks, createRegistries } from '../src/plugins.js';
import { closestInteractionPoint } from '../src/interaction/geometry.js';
import { InteractionReach } from '../src/interaction/interaction-reach.js';
import { createPlayerInteraction } from '../src/player/player-interaction.js';
import { WorldObject } from '../src/world/world-object.js';

const box = { minX: 2, maxX: 6, minZ: -1, maxZ: 1, minY: 0, height: 1 };

test('reach geometry is usable without a player or UI and follows actor posture', () => {
  const position = { x: 0, y: 0, z: 0 };
  const obstruction = { minX: .4, maxX: .6, minZ: -1, maxZ: 1, minY: 0, height: .6 };
  const action = { target: { x: 1, y: 1, z: 0 } };
  let height = 1;
  const reach = new InteractionReach({ position: () => position, reachHeight: () => height, colliders: () => [obstruction] });
  assert.equal(reach.distanceTo(action.target, action), 1);
  assert.equal(reach.hasClearReach(action), true);
  height = .1;
  assert.equal(reach.hasClearReach(action), false);
  position.y = 3;
  assert.equal(reach.distanceTo(action.target, action), Infinity);
});
test('interaction point follows the closest collider surface, not its origin', () => {
  const point = new THREE.Vector3();
  const player = new THREE.Vector3(1, 0, .8);
  assert.deepEqual(closestInteractionPoint(player, box, point).toArray(), [2, 0, .8]);
  const cylinder = { minX: -2, maxX: 2, minZ: -2, maxZ: 2, round: true, inner: 1 };
  assert.deepEqual(closestInteractionPoint(new THREE.Vector3(0, 0, 0), cylinder, point).toArray(), [1, 0, 0]);
  const high = { ...box, minY: 3, height: 4 };
  assert.equal(closestInteractionPoint(player, high, point), null);
  assert.deepEqual(closestInteractionPoint(player, [high, box], point).toArray(), [2, 0, .8]);
});

function setup(action, { colliders = () => [], stage } = {}) {
  const old = globalThis.document;
  globalThis.document = { getElementById: () => null };
  try {
    const hooks = createHooks(), registries = createRegistries(hooks);
    const group = new THREE.Group();
    const entry = { stage, action: () => action };
    const off = registries.register('interactable', 'test', entry);
    const interaction = createPlayerInteraction({ host: { registries }, hooks, t: key => key, bindings: {},
      group, sitState: {}, seats: () => [], colliders, isBlocked: () => false });
    return { interaction, group, hooks, registries, off, entry };
  } finally { globalThis.document = old; }
}

test('default approach is shorter; personal settings remain direct reach only', () => {
  const action = { target: { x: 4, z: 0 }, reach: 1.2, verb: 'settings', run() {} };
  const { interaction } = setup(action);
  assert.equal(interaction.find(), null);
  action.target.x = 2;
  assert.equal(interaction.find(), action);
  action.approach = false;
  assert.equal(interaction.find(), null);
  action.target.x = 1.2;
  assert.equal(interaction.find(), action);
  action.target.x = 4;
  action.approach = true;
  action.approachRange = 5;
  assert.equal(interaction.find(), action);
});

test('approach cannot execute an action from an earlier registration', () => {
  let calls = 0;
  const action = { target: { x: 2, z: 0 }, reach: 1.2, run: () => calls++ };
  const { interaction, group, registries, off, entry } = setup(action);
  assert.equal(interaction.run(), action);
  off();
  registries.register('interactable', 'test', entry);
  group.position.x = 1;
  interaction.update();
  assert.equal(interaction.isApproaching(), false);
  assert.equal(calls, 0);
  assert.equal(interaction.run(), action);
  assert.equal(calls, 1);
});

test('a managed target can ignore only its own final collider interval and not another object', () => {
  const object = new WorldObject('device', 'marker');
  const wall = new WorldObject('wall', 'wall');
  const shape = { minX: .7, maxX: 1.3, minZ: -1, maxZ: 1, minY: 0, height: 2 };
  const own = object.bind({ ...shape });
  const other = wall.bind({ ...shape });
  const action = { target: object.bind({ x: 1, y: 1, z: 0 }), run() {} };
  const blockers = [own];
  object.activate(); wall.activate();
  const { interaction } = setup(action, { colliders: () => blockers });
  assert.equal(interaction.find(), action);
  blockers.push(other);
  assert.equal(interaction.find(), null);
  blockers.pop();
  assert.equal(interaction.find(), action);
  object.dispose();
  action.occlusion = false;
  assert.equal(interaction.find(), null);
});

test('a wide object can be used along its edge and cannot be used outside its reach', () => {
  let used = 0;
  const action = { target: { x: 4, z: 0 }, interactionBounds: box, reach: 1.25, run: () => used++ };
  const { group, interaction } = setup(action);
  group.position.set(1, 0, .8);
  assert.equal(interaction.run(), action);
  assert.equal(used, 1);
  group.position.x = 0;
  assert.equal(interaction.run(), action);
  assert.equal(interaction.isApproaching(), true);
  group.position.x = .9;
  interaction.update();
  assert.equal(used, 2);
});

test('auto approach cannot execute after the target moves away or a portal changes area', () => {
  let used = 0;
  const action = { target: { x: 2, z: 0 }, approachTarget: { x: 1, z: 0 }, reach: 1.25, run: () => used++ };
  const { group, interaction, hooks } = setup(action);
  interaction.run();
  group.position.x = 1;
  action.target.x = 4;
  interaction.update();
  assert.equal(used, 0);
  group.position.x = 0; action.target.x = 2;
  interaction.run();
  hooks.emit('portal:enter', {});
  assert.equal(interaction.isApproaching(), false);
});

test('a moving obstruction cancels approach before the action can run', () => {
  const blockers = [];
  let used = 0;
  const action = { target: { x: 2.2, y: 1, z: 0 }, approachTarget: { x: 1, z: 0 }, reach: 1.25, run: () => used++ };
  const { group, interaction } = setup(action, { colliders: () => blockers });
  assert.equal(interaction.run(), action);
  assert.equal(interaction.isApproaching(), true);
  blockers.push({ minX: 1.2, maxX: 1.4, minZ: -1, maxZ: 1, minY: 0, height: 2 });
  group.position.x = 1;
  interaction.update();
  assert.equal(interaction.isApproaching(), false);
  assert.equal(used, 0);
  blockers.length = 0;
  assert.equal(interaction.run(), action);
  assert.equal(used, 1);
});

test('first stage and a selection filter cannot bypass occlusion', () => {
  const wall = { minX: .4, maxX: .6, minZ: -1, maxZ: 1, minY: 0, height: 2 };
  let used = 0;
  const action = { target: { x: 1, y: 1, z: 0 }, run: () => used++ };
  const { hooks, interaction } = setup(action, { stage: 'first', colliders: () => [wall] });
  assert.equal(interaction.find(), null);
  hooks.filter('action:select', () => action);
  assert.equal(interaction.find(), null);
  assert.equal(interaction.run(), null);
  assert.equal(used, 0);
  action.occlusion = false;
  assert.equal(interaction.run(), action);
  assert.equal(used, 1);
});

test('a blocked declared approach pose fails with a reason instead of pushing into furniture', () => {
  let used = 0;
  const failures = [];
  const table = { id: 'low-table', minX: 0.7, maxX: 1.3, minZ: -0.5, maxZ: 0.5, topY: 0.4 };
  const action = { target: { x: 2, y: 1, z: 0 }, approachTarget: { x: 1, z: 0 }, reach: 1.25, run: () => used++ };
  const { hooks, interaction } = setup(action, { colliders: () => [table] });
  hooks.on('action:approach-failed', (failure) => failures.push(failure));
  assert.equal(interaction.run(), null);
  assert.equal(interaction.isApproaching(), false);
  assert.equal(used, 0);
  assert.deepEqual(failures.map(({ reason, blockerId }) => ({ reason, blockerId })),
    [{ reason: 'approach-blocked', blockerId: 'low-table' }]);
  // Moving the table away lets the same declaration approach and run.
  table.minZ = 2; table.maxZ = 3;
  assert.equal(interaction.run(), action);
  assert.equal(interaction.isApproaching(), true);
});

test('an approach follows a small move but stops when the target leaves the approach range', () => {
  let used = 0;
  const failures = [];
  const action = { target: { x: 2, y: 1, z: 0 }, reach: 1, run: () => used++ };
  const { hooks, interaction } = setup(action);
  hooks.on('action:approach-failed', ({ reason }) => failures.push(reason));
  assert.equal(interaction.run(), action);
  action.target.x = 2.3;
  interaction.update(.05);
  assert.equal(interaction.isApproaching(), true);
  action.target.x = 9;
  interaction.update(.05);
  assert.equal(interaction.isApproaching(), false);
  assert.deepEqual(failures, ['target-moved']);
  assert.equal(used, 0);
});
