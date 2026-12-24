import assert from 'node:assert/strict';
import test from 'node:test';
import { climbBaselineStairs, createHeadlessBaseline } from '../experiments/v2-baseline/headless.js';
import { createBaselineWorld, PROBES, SPAWNS } from '../experiments/v2-baseline/world.js';
import { DOOR_ID } from '../experiments/v2-baseline/device-state.js';

test('baseline picks the correct floor and seat with overlapping XZ', () => {
  const { actor, spatial, interaction, world } = createHeadlessBaseline();
  for (const [probe, id] of [['groundSeat', 'lab-floor'], ['upperSeat', 'lab-deck']]) {
    actor.position.set(...PROBES[probe]);
    assert.equal(spatial.getCurrentSupport().id, id);
    assert.deepEqual(world.rooms.lab.seats.map(seat => spatial.canReachSeat(seat)), [id === 'lab-floor', id === 'lab-deck']);
    assert.equal(interaction.find()?.name, id === 'lab-floor' ? 'ground-seat' : 'upper-seat');
  }
});

test('baseline uses the shape edge of a big board and moves the crate collider with its mesh', () => {
  const { actor, interaction, world, door, tick } = createHeadlessBaseline();
  actor.position.set(...PROBES.boardEdge);
  assert.equal(interaction.find()?.name, 'Board');
  interaction.run();
  tick();
  assert.equal(door.state.open, true);
  assert.equal(world.rooms.annex.colliders.includes(world.door.data), false);
  actor.position.set(...PROBES.boardFar);
  assert.equal(interaction.find(), null);
  actor.position.set(...PROBES.crate);
  const before = world.crate.mesh.position.z;
  assert.equal(interaction.run()?.name, 'Crate');
  assert.notEqual(world.crate.mesh.position.z, before);
  assert.equal((world.crate.data.minZ + world.crate.data.maxZ) / 2, world.crate.mesh.position.z);
});

test('baseline can travel via current portal API in both directions', () => {
  const { actor, portals, rooms, interaction } = createHeadlessBaseline();
  for (const [probe, portalId, destination, other] of [
    ['labPortal', 'to-annex', 'annex', 'lab'],
    ['annexPortal', 'to-lab', 'lab', 'annex']
  ]) {
    actor.position.set(...PROBES[probe]);
    assert.ok(portals.use(portalId));
    assert.equal(portals.use(portalId), false);
    portals.controller.update(1 / 60);
    rooms.updateVisibility();
    assert.equal(portals.room(), destination);
    assert.deepEqual(actor.position.toArray(), [SPAWNS[destination].x, 0, SPAWNS[destination].z]);
    assert.equal(actor.rotation.y, SPAWNS[destination].yaw);
    assert.equal(rooms.get(destination).group.visible, true);
    assert.equal(rooms.get(other).group.visible, false);
    assert.equal(interaction.isApproaching(), false);
  }
});

test('the door action applies presentation and collision, and unloading the device removes its operations', async () => {
  const { host, world, entities, door, tick } = createHeadlessBaseline();
  const set = async open => { const result = entities.perform(DOOR_ID, 'set', open); tick(); return result; };
  assert.equal((await set('true')).ok, false);
  assert.equal((await set(true)).ok, true);
  assert.equal(door.state.count, 1);
  assert.equal(world.door.mesh.visible, false);
  assert.equal(world.rooms.annex.colliders.includes(world.door.data), false);
  await set(false);
  assert.equal(world.door.mesh.visible, true);
  assert.equal(world.rooms.annex.colliders.includes(world.door.data), true);
  assert.equal(door.state.count, 2);
  assert.ok(host.unload('baseline-device'));
  assert.equal(host.registries.of('interactable').has('baseline-board'), false);
  assert.equal(entities.get(DOOR_ID), undefined);
});

test('door presentation can be disposed and rebuilt from the same shared state', async () => {
  const { world: first, entities, door, tick } = createHeadlessBaseline();
  first.disposePresentation();
  assert.equal(first.scene.children.length, 0);
  const toggled = entities.perform(door, 'toggle');
  tick();
  assert.equal((await toggled).ok, true);
  assert.equal(first.door.mesh.visible, true);
  const next = createBaselineWorld();
  next.showDoor(door.state.open);
  assert.equal(next.door.mesh.visible, false);
  assert.equal(next.rooms.annex.colliders.includes(next.door.data), false);
  next.showDoor(false);
  assert.equal(next.door.mesh.visible, true);
  assert.equal(next.rooms.annex.colliders.includes(next.door.data), true);
  next.disposePresentation();
});

test('disposing presentation retires its operations but does not remove the shared state', () => {
  const { actor, interaction, world, host, entities, door, tick } = createHeadlessBaseline();
  actor.position.set(...PROBES.switchFront);
  const action = interaction.find();
  assert.equal(action.name, 'Switch');
  world.disposePresentation();
  assert.equal(action.available(), false);
  assert.equal(host.registries.of('interactable').get('baseline-switch').action(), null);
  assert.equal(door.state.count, 0);
  void entities.perform(door, 'toggle');
  tick();
  assert.equal(door.state.open, true);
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
  const { actor, interaction, door, tick } = createHeadlessBaseline();
  actor.position.set(...PROBES.switchBehindWall);
  assert.equal(interaction.find()?.name, undefined);
  assert.equal(interaction.run(), null);
  tick();
  assert.equal(door.state.open, false);
  actor.position.set(...PROBES.switchFront);
  assert.equal(interaction.find()?.name, 'Switch');
  assert.equal(interaction.run()?.name, 'Switch');
  tick();
  assert.equal(door.state.open, true);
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

test('the sit prompt is honoured from every distance it is shown at', () => {
  const { actor, interaction } = createHeadlessBaseline();
  for (const distance of [0.6, 0.89, 0.95, 1.2, 1.45]) {
    actor.position.set(-2, 0, -3 + distance);
    assert.equal(interaction.update()?.name, 'ground-seat', `${distance} m`);
    assert.ok(interaction.run(), `${distance} m`);
    assert.equal(interaction.isApproaching(), distance > 0.9, `${distance} m`);
    interaction.cancelApproach();
  }
});
