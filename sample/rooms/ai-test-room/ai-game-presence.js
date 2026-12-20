// Registers a room exhibit as an ai-game for ai-companion. While the companion is in auto mode and the
// exhibit is active, the companion walks to the goal and stands there. Keep ambient exhibits inactive
// until the visitor approaches; otherwise the first registered exhibit can commandeer MetAI all room long.
// present() is true only while the companion is actually standing at the goal, so the exhibit's AI acts only then.
const ARRIVE_DISTANCE = 1.2;
// If the companion stops reporting for this long, it no longer counts as present.
const PRESENT_WINDOW = 0.6;

const clock = () => performance.now() / 1000;

export function playerNear(player, target, radius = 5.5) {
  const position = player?.group?.position ?? player?.position;
  return Number.isFinite(position?.x) && Number.isFinite(position?.z) &&
    Math.hypot(position.x - target.x, position.z - target.z) <= radius;
}

export function aiRoomBounds(x, z) {
  return { minX: x - 6, maxX: x + 18, minZ: z - 42, maxZ: z + 6 };
}

export function registerAiGame(host, id, { active, goal, face, order = () => 'wait', reach = 0.6, boxes, bounds, leave }) {
  let arrived = false;
  let lastSeen = -Infinity;
  const present = () => arrived && clock() - lastSeen < PRESENT_WINDOW;
  host.registries.register('ai-game', id, {
    active,
    present,
    paused: () => false,
    update: (body, _companionOrder, _dt, { people = [] } = {}) => {
      const p = body?.position ?? body?.record?.position;
      arrived = !!p && Math.hypot(p.x - goal.x, p.z - goal.z) <= ARRIVE_DISTANCE;
      lastSeen = clock();
      return { goal, reach, face, friend: people[0], order: order(), action: {} };
    },
    world: () => ({ boxes, bounds }),
    leave: leave ?? (() => {}),
  });
  return { present };
}
