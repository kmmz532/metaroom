// Select hiding places only where furniture and walls leave a clear side entrance.
// Coordinates are local to the center of a numbered room.
export function shojiShelterLayout(blocked, firstSide = -1, closets = false) {
  const result = [];
  const intersects = (a, b) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
  const clear = box => !blocked.some(other => intersects(box, other));
  for (const side of [firstSide, -firstSide]) {
    for (const screenZ of [2.12, 2.32, 2.45]) {
      const x = side * 3.02, z = screenZ + .62, targetX = side * 1.86, width = 1.48;
      const wall = { minX: x - width / 2, maxX: x + width / 2, minZ: screenZ - .10, maxZ: screenZ + .10 };
      const route = { minX: Math.min(x, targetX) - .25, maxX: Math.max(x, targetX) + .25, minZ: z - .25, maxZ: z + .25 };
      if (!clear(wall) || !clear(route)) continue;
      // A real closet reserves the whole enclosure, not just the screen.
      const closetZ = screenZ + .84;
      const closet = side > 0 && closets && screenZ <= 2.32 && clear({
        minX: x - width / 2 - .05, maxX: x + width / 2 + .05,
        minZ: screenZ - .10, maxZ: screenZ + 1.12
      }) && clear({ ...route, minZ: closetZ - .25, maxZ: closetZ + .25 });
      result.push({ side, x, z: closet ? closetZ : z, targetX, screenZ, width, kind: side < 0 ? 'screen' : closet ? 'closet' : 'alcove' });
      break;
    }
  }
  return result;
}

// Physical furniture is concealed only after using it, not by jumping onto it.
// The separate entrance point stays outside the obstacle.
export const futonShelter = (x, z) => ({
  kind: 'futon', x, z, targetX: x + 1.02, targetZ: z,
  minX: x - .44, maxX: x + .44, minZ: z - .7, maxZ: z + .7
});

// The tablecloth reaches the floor; the approach stays outside the table's solid footprint.
export const tableShelter = (x, z) => ({
  kind: 'table', x, z, targetX: x - Math.sign(x) * 1.04, targetZ: z,
  minX: x - .42, maxX: x + .42, minZ: z - .28, maxZ: z + .28
});

export const requiresCover = shelter => ['futon', 'closet', 'table'].includes(shelter?.kind);

export function shojiShelterContains(shelter, room, pos, concealed = false) {
  if (!pos || shelter.room !== room || (requiresCover(shelter) && !concealed)) return false;
  const b = shelter.bounds;
  return (pos.y ?? 0) < .45 && pos.x > b.minX && pos.x < b.maxX && pos.z > b.minZ && pos.z < b.maxZ;
}
