// Keeps the third-person camera inside a box-shaped room: it comes closer instead of entering a wall.
//
//   const roomCamera = createRoomCamera()
//   roomCamera.update(camera.position, head, bounds, dt): after the view has placed the camera.
//     bounds is { minX, maxX, minZ, maxZ, maxY }. reset() when the view changes
const GAP = 0.18;
const RETURN_SPEED = 5;

export function createRoomCamera() {
  let share = 1;
  return {
    reset() { share = 1; },
    update(position, head, bounds, dt) {
      // The part of the way from the head to the camera that is inside the room.
      let free = 1;
      const limit = (from, to, low, high) => {
        if (to > high) free = Math.min(free, (high - from) / (to - from));
        else if (to < low) free = Math.min(free, (low - from) / (to - from));
      };
      limit(head.x, position.x, bounds.minX + GAP, bounds.maxX - GAP);
      limit(head.z, position.z, bounds.minZ + GAP, bounds.maxZ - GAP);
      limit(head.y, position.y, 0.15, bounds.maxY ?? Infinity);
      free = Math.max(0.08, free);
      // Come closer at once, and move back gradually.
      share = free < share ? free : Math.min(free, share + (free - share) * Math.min(1, dt * RETURN_SPEED));
      position.x = head.x + (position.x - head.x) * share;
      position.y = head.y + (position.y - head.y) * share;
      position.z = head.z + (position.z - head.z) * share;
    }
  };
}
