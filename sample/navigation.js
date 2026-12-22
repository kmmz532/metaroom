// Sample place-menu / respawn navigation on the Destination contract
// (V2-04), extracted from main.js so travel rules live in one place.
import { createDestinationRegistry, createTransition } from 'metaroom/world';

// places: { roomId: { point: {x, z, yaw?}, yaw? } }
export function createSampleNavigation({ places, currentArea, canTravel, isUsing, apply, onUnavailable }) {
  const destinations = createDestinationRegistry();
  for (const [area, { point, yaw = point.yaw ?? 0 }] of Object.entries(places)) {
    destinations.register({ worldId: 'sample', roomId: area, spawnId: 'entrance' },
      () => ({ position: [point.x, 0, point.z], yaw }));
  }
  const transition = createTransition({
    registry: destinations,
    current: { worldId: 'sample', roomId: currentArea, spawnId: 'entrance' },
    apply
  });
  async function travelTo(area, { force = false } = {}) {
    if ((!force && !canTravel()) || isUsing() || transition.inProgress()) {
      onUnavailable();
      return { ok: false, code: 'unavailable' };
    }
    const result = await transition.request(
      { worldId: 'sample', roomId: area, spawnId: 'entrance' });
    if (!result.ok) onUnavailable();
    return result;
  }
  return { travelTo, current: transition.current, inProgress: transition.inProgress };
}
