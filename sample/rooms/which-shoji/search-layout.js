// Placement is independent of the hidden key. A physical search target must
// be reachable without walking through a tub, table, wall or another box.
export function searchLayout(preferred, blocked, surfaces, visibleSlot, reserved = []) {
  const obstacles = [...blocked], approaches = [...reserved];
  const rect = (x, z, w, d = w) => ({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  const intersects = (a, b) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
  const clear = (box, list) => !list.some(other => intersects(box, other));
  const targetBox = entry => rect(entry.targetX, entry.targetZ, .58);
  const slots = Array(preferred.length);
  if (Number.isInteger(visibleSlot)) {
    const wanted = preferred[visibleSlot];
    const candidate = surfaces.filter(s => clear(targetBox(s), obstacles))
      .sort((a, b) => Math.hypot(a.x - wanted.x, a.z - wanted.z) - Math.hypot(b.x - wanted.x, b.z - wanted.z))[0];
    if (candidate) {
      slots[visibleSlot] = { ...candidate, surface: true };
      approaches.push(targetBox(candidate));
    }
  }
  const fallback = [];
  for (const z of [-1.6, -.65, .35, 1.35, 2.3]) {
    for (const x of [-1.85, 1.85, -1.15, 1.15, -.65, .65, -2.65, 2.65]) {
      fallback.push({ x, z, targetX: x, targetZ: z + .66 });
    }
  }
  for (const [slot, wanted] of preferred.entries()) {
    if (slots[slot]) continue;
    const candidates = [wanted, ...fallback];
    const entry = candidates.find(candidate => {
      const box = rect(candidate.x, candidate.z, .66), target = targetBox(candidate);
      return clear(box, obstacles) && clear(box, approaches) && clear(target, obstacles) &&
        clear(target, approaches) && !intersects(rect(candidate.x, candidate.z, .48), target);
    });
    if (!entry) throw new Error('No accessible Which Shoji search placement for slot ' + slot);
    slots[slot] = entry;
    obstacles.push(rect(entry.x, entry.z, .66));
    approaches.push(targetBox(entry));
  }
  return slots;
}
