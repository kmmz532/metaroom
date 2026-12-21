// Baseline navigation through the shared Destination contract (V2-04):
// the place menu and respawn issue the same request a portal would.
import { createDestinationRegistry, createTransition } from 'metaroom/world';

export function createBaselineNavigation({ worldId, spawns, currentArea, apply }) {
  const registry = createDestinationRegistry();
  for (const [areaId, spawn] of Object.entries(spawns)) {
    registry.register({ worldId, areaId, spawnId: 'entrance' },
      () => ({ position: [spawn.x, 0, spawn.z], yaw: spawn.yaw }));
  }
  const transition = createTransition({
    registry,
    current: { worldId, areaId: currentArea, spawnId: 'entrance' },
    apply
  });
  return {
    registry,
    arrival: areaId => registry.resolveSync({ worldId, areaId, spawnId: 'entrance' }),
    visit: areaId => transition.request({ worldId, areaId, spawnId: 'entrance' }),
    current: transition.current,
    inProgress: transition.inProgress
  };
}
