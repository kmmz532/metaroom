import { polygonContact } from '../physics/polygon.js';

// World-space interaction volumes can reuse collision boxes or describe smaller handles.
// Never infer them from the whole rendered mesh (decorations and invisible geometry differ).
export function closestInteractionPoint(position, bounds, out, anchorY = 0) {
  if (![position?.x, position?.y, position?.z].every(Number.isFinite)) return null;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  let best = Infinity, point = null;
  for (const box of Array.isArray(bounds) ? bounds : [bounds]) {
    if (!box) continue;
    const { minX, maxX, minZ, maxZ } = box;
    const minY = box.minY ?? anchorY;
    const maxY = box.maxY ?? box.height ?? box.topY ?? Math.max(minY, anchorY);
    if (![minX, maxX, minY, maxY, minZ, maxZ].every(Number.isFinite) ||
        minX > maxX || minY > maxY || minZ > maxZ) continue;
    let x = clamp(position.x, minX, maxX), z = clamp(position.z, minZ, maxZ);
    const y = clamp(position.y, minY, maxY);
    if (box.polygon) ({ x, z } = polygonContact(position, box.polygon));
    else if (box.round) {
      const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
      const radius = (maxX - minX) / 2, inner = clamp(box.inner ?? 0, 0, radius);
      const dx = position.x - cx, dz = position.z - cz, distance = Math.hypot(dx, dz);
      const r = clamp(distance, inner, radius);
      x = cx + (distance > 0 ? dx * r / distance : r);
      z = cz + (distance > 0 ? dz * r / distance : 0);
    }
    // Preserve the player's floor isolation while choosing the closest part of a compound object.
    if (Math.abs(y - position.y) > 1.75) continue;
    const distance = (x - position.x) ** 2 + (z - position.z) ** 2;
    if (distance < best) { best = distance; point = out.set(x, y, z); }
  }
  return point;
}
