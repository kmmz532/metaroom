import assert from 'node:assert/strict';
import test from 'node:test';
import { climbBaselineStairs, createHeadlessBaseline } from '../experiments/v2-baseline/headless.js';
import { createBaselineWorld, PROBES, SPAWNS } from '../experiments/v2-baseline/world.js';
import { applyDoorAction, createBaselineRuntime, DOOR_ID } from '../experiments/v2-baseline/device-state.js';

test('baseline picks the correct floor and seat with overlapping XZ', () => {
  const { actor, spatial, interaction, world } = createHeadlessBaseline();
  for (const [probe, id] of [['groundSeat', 'lab-floor'], ['upperSeat', 'lab-deck']]) {
    actor.position.set(...PROBES[probe]);
    assert.equal(spatial.getCurrentSupport().id, id);
    assert.deepEqual(world.areas.lab.seats.map(seat => spatial.canReachSeat(seat)), [id === 'lab-floor', id === 'lab-deck']);
    assert.equal(interaction.find()?.name, id === 'lab-floor' ? 'ground-seat' : 'upper-seat');
  }
});

test('baseline uses the shape edge of a big board and moves the crate collider with its mesh', () => {
  const { actor, interaction, world } = createHeadlessBaseline();
  actor.position.set(...PROBES.boardEdge);
  assert.equal(interaction.find()?.name, 'Board');
  interaction.run();
  assert.equal(world.isOpen(), true);
  assert.equal(world.areas.annex.colliders.includes(world.door.data), false);
  actor.position.set(...PROBES.boardFar);
  assert.equal(interaction.find(), null);
  actor.position.set(...PROBES.crate);
  const before = world.crate.mesh.position.z;
  assert.equal(interaction.run()?.name, 'Crate');
  assert.notEqual(world.crate.mesh.position.z, before);
  assert.equal((world.crate.data.minZ + world.crate.data.maxZ) / 2, world.crate.mesh.position.z);
});

test('baseline can travel via current portal API in both directions', () => {
  const { actor, portals, areas, interaction } = createHeadlessBaseline();
  for (const [probe, portalId, destination, other] of [
    ['labPortal', 'to-annex', 'annex', 'lab'],
    ['annexPortal', 'to-lab', 'lab', 'annex']
  ]) {
    actor.position.set(...PROBES[probe]);
    assert.ok(portals.use(portalId));
    assert.equal(portals.use(portalId), false);
    portals.controller.update(1 / 60);
    areas.updateVisibility();
    assert.equal(portals.area(), destination);
    assert.deepEqual(actor.position.toArray(), [SPAWNS[destination].x, 0, SPAWNS[destination].z]);
    assert.equal(actor.rotation.y, SPAWNS[destination].yaw);
    assert.equal(areas.get(destination).group.visible, true);
    assert.equal(areas.get(other).group.visible, false);
    assert.equal(interaction.isApproaching(), false);
  }
});

test('baseline shared state validates type, applies presentation/collision and unregisters on unload', () => {
  const { host, world } = createHeadlessBaseline();
  const shared = host.shared.get('baseline:door-open');
  assert.equal(shared.validate('true'), false);
  assert.equal(shared.validate(true), true);
  shared.apply(true);
  assert.equal(world.runtime.read(DOOR_ID).version, 1);
  assert.equal(shared.read(), true);
  assert.equal(world.door.mesh.visible, false);
  shared.apply(false);
  assert.equal(world.runtime.read(DOOR_ID).version, 2);
  assert.equal(world.door.mesh.visible, true);
  assert.equal(world.areas.annex.colliders.includes(world.door.data), true);
  assert.ok(host.unload('baseline-device'));
  assert.equal(host.shared.get('baseline:door-open'), undefined);
  assert.equal(host.registries.of('interactable').has('baseline-board'), false);
  assert.equal(world.runtime.read(DOOR_ID).version, 2);
});

test('door presentation can be disposed and rebuilt from the same logical state', () => {
  const runtime = createBaselineRuntime();
  const first = createBaselineWorld(undefined, runtime);
  assert.equal(first.door.mesh.visible, true);
  first.disposePresentation();
  assert.equal(first.scene.children.length, 0);
  assert.equal(applyDoorAction(runtime, 'toggle').ok, true);
  assert.equal(first.door.mesh.visible, true);
  const next = createBaselineWorld(undefined, runtime);
  assert.equal(next.door.mesh.visible, false);
  assert.equal(next.areas.annex.colliders.includes(next.door.data), false);
  assert.equal(next.runtime.read(DOOR_ID).version, 1);
  applyDoorAction(runtime, 'toggle');
  assert.equal(next.door.mesh.visible, true);
  assert.equal(next.areas.annex.colliders.includes(next.door.data), true);
  next.disposePresentation();
});

test('disposing presentation retires its operations but does not remove logical state', () => {
  const { actor, interaction, world, host } = createHeadlessBaseline();
  actor.position.set(...PROBES.switchFront);
  const action = interaction.find();
  assert.equal(action.name, 'Switch');
  world.disposePresentation();
  assert.equal(action.available(), false);
  assert.equal(host.registries.of('interactable').get('baseline-switch').action(), null);
  assert.equal(world.runtime.read(DOOR_ID).version, 0);
  assert.equal(applyDoorAction(world.runtime, 'toggle').ok, true);
  assert.equal(world.runtime.read(DOOR_ID).state.open, true);
  assert.equal(host.unload('baseline-device'), true);
  assert.equal(world.runtime.read(DOOR_ID).version, 1);
});

test('baseline movement permits a clear passage below the deck and blocks the partition', () => {
  const { actor, movement } = createHeadlessBaseline();
  actor.position.set(-3, 0, -3);
  movement.resolveCollisions(actor.position, 0);
  assert.deepEqual(actor.position.toArray(), [-3, 0, -3]);
  actor.position.set(-.15, 0, 2);
  movement.resolveCollisions(actor.position, 0);
  assert.ok(actor.position.x <= -.35);
});

test('baseline jump under deck is capped by ceiling', () => {
  const { actor, movement } = createHeadlessBaseline();
  actor.position.set(-3, 0, -3);
  movement.startJump();
  let max = 0;
  for (let i = 0; i < 120; i++) { movement.updateCrouchJump(1 / 60); max = Math.max(max, actor.position.y); }
  assert.ok(max <= 2.8 - 1.6 - .05 + 1e-6);
  assert.equal(actor.position.y, 0);
});

test('baseline wall hides the action on the opposite side but the switch remains usable from the front', () => {
  const { actor, interaction, world } = createHeadlessBaseline();
  actor.position.set(...PROBES.switchBehindWall);
  assert.equal(interaction.find()?.name, undefined);
  assert.equal(interaction.run(), null);
  assert.equal(world.isOpen(), false);
  actor.position.set(...PROBES.switchFront);
  assert.equal(interaction.find()?.name, 'Switch');
  assert.equal(interaction.run()?.name, 'Switch');
  assert.equal(world.isOpen(), true);
});

test('baseline normal walking reaches the upper floor and returns by the stairs', () => {
  const baseline = createHeadlessBaseline();
  const [, y] = climbBaselineStairs(baseline);
  assert.ok(y >= 2.95);
  assert.equal(baseline.spatial.getCurrentSupport()?.id, 'lab-deck');
  for (let tick = 0; tick < 550; tick++) {
    baseline.movement.updateCrouchJump(1 / 60);
    baseline.movement.updatePlayerMovement(1 / 60, { forward: 1, right: 0, speed: 1 });
  }
  assert.ok(Math.abs(baseline.actor.position.y) < 1e-6);
  assert.equal(baseline.spatial.getCurrentSupport()?.id, 'lab-floor');
});
