import * as THREE from 'three';
import { createPluginHost } from 'metaroom/plugins.js';
import { createSpatialQuery } from 'metaroom/player/spatial.js';
import { createPlayerInteraction } from 'metaroom/player/player-interaction.js';
import { createMovement } from 'metaroom/player/movement.js';
import { createSitState } from 'metaroom/player/sitting.js';
import { createAreas } from 'metaroom/world/areas.js';
import portal from 'metaroom/plugins/portal';
import { createBaselineWorld, registerBaselineAreas, baselineDevice, portalDefinitions, SPAWNS } from './world.js';

// Simulation only: use the real selection/controller with no DOM prompt.
export function createHeadlessBaseline() {
  const host = createPluginHost();
  const { hooks } = host;
  const world = createBaselineWorld();
  registerBaselineAreas(host, world);
  const actor = new THREE.Group();
  actor.position.set(SPAWNS.lab.x, 0, SPAWNS.lab.z);
  host.use(portal({ area: 'lab', player: { group: actor }, portals: portalDefinitions() }));
  const portals = host.plugins.get('portal');
  const areas = createAreas(host, { current: portals.area });
  host.use(baselineDevice(world, portals.area));
  const spatial = createSpatialQuery({ actor, supports: areas.supports });
  const sitState = createSitState();
  const sitting = { state: sitState, standUp() {}, sitDown() {} };
  const movement = createMovement({
    player: actor, radius: .25, spatial,
    world: { clampToArea: (pos, radius) => (areas.clamp(pos, radius), true), colliders: areas.colliders, supports: areas.supports, ceiling: pos => areas.current().ceilingAt(pos) },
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
      sitState, sitting, seats: () => world.areas[portals.area()].seats, spatial, colliders: areas.colliders, isBlocked: () => false });
  } finally {
    if (old === undefined) delete globalThis.document;
    else globalThis.document = old;
  }
  return { world, host, actor, areas, portals, spatial, movement, interaction };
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
