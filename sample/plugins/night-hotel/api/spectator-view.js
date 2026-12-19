// The camera of an eliminated visitor, who watches another member through the usual view modes.
//
//   const spectator = createSpectatorView(player)
//   spectator.follow(target, { bounds, ceiling }): draw one frame. target is a remote player.
//     bounds keeps the third-person camera inside a room; ceiling is the highest camera position (m)
import * as THREE from 'three';

const WALL_GAP = 0.12;

export function createSpectatorView(player) {
  const head = new THREE.Vector3();
  return {
    follow(target, { bounds = null, ceiling = Infinity } = {}) {
      const { view } = player, photo = player.photo.state, at = target.position;
      const height = (target.avatarHeight || 1.6) * (1 - 0.72 * (target.prone ?? 0));
      head.copy(at);
      head.y += Math.max(0.35, height * 0.88);
      if (photo.active) {
        head.add(photo.shift);
        head.y += photo.lift;
      }
      // Only first-person observation follows the target's heading.
      // Orbit views retain the observer's normal look input.
      const { yaw, pitch } = view.state;
      const follow = !photo.active && view.state.mode === 1 && Number.isFinite(target.heading);
      if (follow) {
        view.setYaw(target.heading);
        view.setPitch(0);
      }
      try {
        view.update({
          head, height, baseY: at.y + (photo.active ? photo.lift : 0),
          clamp(position) {
            if (bounds && view.state.mode === 2) {
              position.x = THREE.MathUtils.clamp(position.x, bounds.minX + WALL_GAP, bounds.maxX - WALL_GAP);
              position.z = THREE.MathUtils.clamp(position.z, bounds.minZ + WALL_GAP, bounds.maxZ - WALL_GAP);
            }
            position.y = THREE.MathUtils.clamp(position.y, 0.15, ceiling);
          }
        });
      } finally {
        if (follow) {
          view.setYaw(yaw);
          view.setPitch(pitch);
        }
      }
    }
  };
}
