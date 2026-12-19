// Select hiding places only where furniture and walls leave a clear side entrance.
// Coordinates are local to the center of a numbered room.
export function shojiShelterLayout(blocked, firstSide = -1) {
  const result = [];
  const intersects = (a, b) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
  const clear = box => !blocked.some(other => intersects(box, other));
  for (const side of [firstSide, -firstSide]) {
    for (const screenZ of [2.12, 2.32, 2.45]) {
      const x = side * 3.02, z = screenZ + .62, targetX = side * 1.86, width = 1.48;
      const wall = { minX: x - width / 2, maxX: x + width / 2, minZ: screenZ - .10, maxZ: screenZ + .10 };
      const route = { minX: Math.min(x, targetX) - .25, maxX: Math.max(x, targetX) + .25, minZ: z - .25, maxZ: z + .25 };
      if (!clear(wall) || !clear(route)) continue;
      result.push({ side, x, z, targetX, screenZ, width, kind: side < 0 ? 'screen' : 'alcove' });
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

export function shojiShelterContains(shelter, room, pos, concealed = false) {
  if (!pos || shelter.room !== room || (shelter.kind === 'futon' && !concealed)) return false;
  const b = shelter.bounds;
  return (pos.y ?? 0) < .45 && pos.x > b.minX && pos.x < b.maxX && pos.z > b.minZ && pos.z < b.maxZ;
}
