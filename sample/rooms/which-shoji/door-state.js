// The final exit is only traversable once the run has accepted the whole puzzle.
// A wrong preview (even of the final exit) must close again.
export function updateShojiDoor(door, passed, confirmed, dt) {
  if (passed || confirmed) {
    door.open = true;
    door.timeout = 0;
  } else if (door.confirmed) {
    door.open = false;
  }
  door.confirmed = confirmed;
  if (door.timeout > 0) {
    door.timeout = Math.max(0, door.timeout - dt);
    if (!door.timeout && !passed) door.open = false;
  }
  return !passed && !confirmed && door.timeout > 0 && door.open;
}
export const shojiDoorPassable = (door, passed) => passed && door.amount >= .93;
