// Baseline navigation through the shared Destination contract (V2-04):
// the place menu and respawn issue the same request a portal would.
import { createDestinationRegistry, createTransition } from 'metaroom/world';

export function createBaselineNavigation({ worldId, spawns, currentRoom, apply }) {
  const registry = createDestinationRegistry();
  for (const [roomId, spawn] of Object.entries(spawns)) {
    registry.register({ worldId, roomId, spawnId: 'entrance' },
      () => ({ position: [spawn.x, 0, spawn.z], yaw: spawn.yaw }));
  }
  const transition = createTransition({
    registry,
    current: { worldId, roomId: currentRoom, spawnId: 'entrance' },
    apply
  });
  const destination = roomId => ({ worldId, roomId, spawnId: 'entrance' });
  return {
    registry,
    destination,
    visit: roomId => transition.request(destination(roomId)),
    current: transition.current,
    inProgress: transition.inProgress
  };
}
