import * as THREE from 'three';
import { createPluginHost } from 'metaroom/plugin-host';
import { createSpatialQuery } from '../../src/player/spatial.js';
import { createPlayerInteraction } from '../../src/player/player-interaction.js';
import { createMovement } from 'metaroom/player/movement.js';
import { createSitState } from 'metaroom/player/sitting.js';
import { createEntityService } from '../../src/world/entity/entity-service.js';
import { TICK } from '../../src/world/entity/entity-world.js';
import { createRooms } from '../../src/world/areas.js';
import portal from 'metaroom/plugins/portal';
import { createBaselineWorld, registerBaselineRooms, baselineDevice, portalDefinitions, SPAWNS } from './world.js';

// Simulation only: use the real selection/controller with no DOM prompt.
export function createHeadlessBaseline() {
  const services = {};
  const host = createPluginHost(services);
  const { hooks } = host;
  const world = createBaselineWorld();
  registerBaselineRooms(host, world);
  const actor = new THREE.Group();
  actor.position.set(SPAWNS.lab.x, 0, SPAWNS.lab.z);
  const entities = services.entities = createEntityService({
    hooks, registries: host.registries, scene: world.scene, player: () => ({ group: actor })
  });
  host.use(portal({ room: 'lab', player: { group: actor }, portals: portalDefinitions() }));
  const portals = host.plugins.get('portal');
  const rooms = createRooms(host, { current: portals.room });
  host.use(baselineDevice(world, portals.room));
  const spatial = createSpatialQuery({ actor, supports: rooms.supports });
  const sitState = createSitState();
  const sitting = { state: sitState, standUp() {}, sitDown() {} };
  const movement = createMovement({
    player: actor, radius: .25, spatial,
    world: { clampToRoom: (pos, radius) => (rooms.clamp(pos, radius), true), colliders: rooms.colliders, supports: rooms.supports, ceiling: pos => rooms.current().ceilingAt(pos) },
    avatarHeight: () => 1.6,
    view: { firstPerson: () => false, secondPerson: () => false, yaw: () => 0 },
    input: { sprintHeld: () => false, setSprintHeld() {}, sneakHeld: () => false, showCrouch() {}, showProne() {} },
    sitting, canChangePosture: () => true, canLieDown: () => true,
    advanceGait() {}, playFootstep() {}, showToast() {}, t: key => key,
    hooks, controllers: host.registries.of('movement')
  });
  const old = globalThis.document;
  let interaction;
  try {
    globalThis.document = { getElementById: () => null };
    interaction = createPlayerInteraction({ host, hooks, t: key => key, bindings: {}, group: actor,
      sitState, sitting, seats: () => world.rooms[portals.room()].seats, spatial, colliders: rooms.colliders, isBlocked: () => false });
  } finally {
    if (old === undefined) delete globalThis.document;
    else globalThis.document = old;
  }
  return { world, host, actor, rooms, portals, spatial, movement, interaction, entities,
    door: host.plugins.get('baseline-device').door, tick: () => hooks.emit('simulation:tick', TICK) };
}

// Drive the actual movement step at a fixed dt/speed, without a jump.
export function climbBaselineStairs(baseline) {
  const { actor, movement } = baseline;
  actor.position.set(3.3, 0, 5.5);
  for (let tick = 0; tick < 550; tick++) {
    movement.updateCrouchJump(1 / 60);
    movement.updatePlayerMovement(1 / 60, { forward: -1, right: 0, speed: 1 });
  }
  return actor.position.toArray();
}
