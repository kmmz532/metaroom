// Translate the existing room-local geometry into the seeded, two-dimensional chain.
import { BEND_Z, contains, entryLocal, exitLocal, localToWorld, roomBounds, worldToLocal, progressZ } from '../night-hotel/world-map.js';
import { ROOM_COUNT, ROOM_DEPTH, ROOM_WIDTH, SHOJI_ORIGIN, createShojiRoomChain, doorPositions, doorWidth, roomCentre, correctDoor } from './layout.js';

export function createShojiSpatialMap(plan) {
  const rooms = createShojiRoomChain(plan);
  const boxes = rooms.map(roomBounds);
  const point = (index, x, z) => localToWorld(rooms[index], { x, z });
  const canonical = (index, at) => point(index, at.x - SHOJI_ORIGIN.x, at.z - SHOJI_ORIGIN.z - roomCentre(index));
  const transformBox = (index, box) => {
    const a = canonical(index, { x: box.minX, z: box.minZ });
    const b = canonical(index, { x: box.maxX, z: box.maxZ });
    return { ...box, minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
      minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
  };
  // A side room is part of its numbered room, not another progression node.
  // Reserve the complete footprint before emitting geometry, including clearance
  // from unrelated rooms and previously placed annexes.
  const annexes = Array(rooms.length).fill(null);
  const overlaps = (a, b, pad = .18) => a.minX < b.maxX + pad && a.maxX > b.minX - pad &&
    a.minZ < b.maxZ + pad && a.maxZ > b.minZ - pad;
  const localBox = (index, minX, maxX, minZ, maxZ) => {
    const a = point(index, minX, minZ), b = point(index, maxX, maxZ);
    return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
      minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
  };
  for (const [index, p] of plan.entries()) {
    if (index < 4 || p.threat || rooms[index].bend || (p.mode !== 'key' && !p.loot)) continue;
    for (const side of [p.clueSide, -p.clueSide]) {
      const inner = ROOM_WIDTH / 2, width = 3.8, depth = 5.0, opening = 1.8;
      const bounds = localBox(index, Math.min(side * inner, side * (inner + width)),
        Math.max(side * inner, side * (inner + width)), -depth / 2, depth / 2);
      if (boxes.some((box, i) => i !== index && overlaps(bounds, box)) ||
          annexes.some(other => other && overlaps(bounds, other.bounds))) continue;
      annexes[index] = { side, inner, width, depth, opening, bounds };
      break;
    }
  }
  const emptyBounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  const union = indices => indices.flatMap(i => [boxes[i], annexes[i]?.bounds]).filter(Boolean).reduce((b, box) => ({
    minX: Math.min(b.minX, box.minX), maxX: Math.max(b.maxX, box.maxX),
    minZ: Math.min(b.minZ, box.minZ), maxZ: Math.max(b.maxZ, box.maxZ)
  }), emptyBounds);
  const inAnnex = (index, at) => Boolean(annexes[index] && contains(annexes[index].bounds, at));
  const locate = position => {
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) return -1;
    // At a shared threshold prefer the next room, as in the original unfolded map.
    for (let i = boxes.length - 1; i >= 0; i--) if (contains(boxes[i], position) || inAnnex(i, position)) return i;
    return -1;
  };
  const progress = (index, at) => {
    const room = rooms[index];
    return (room.centre + ROOM_DEPTH / 2 - progressZ(room, at)) / ROOM_DEPTH;
  };
  const spawn = index => point(index, rooms[index].entryX, ROOM_DEPTH / 2 - 1.1);
  const bounds = union(rooms.map((_, i) => i));
  return {
    rooms, boxes, annexes, bounds, point, canonical, transformBox, locate, progress, spawn, union, inAnnex,
    regionBounds: (index, at) => inAnnex(index, at) ? annexes[index].bounds : boxes[index],
    local: (index, at) => worldToLocal(rooms[index], at),
    yaw: index => Math.PI + rooms[index].quarter * Math.PI / 2,
    entry: index => localToWorld(rooms[index], entryLocal(rooms[index])),
    exit: index => localToWorld(rooms[index], exitLocal(rooms[index])),
    exitAnchor: point(ROOM_COUNT, 0, -ROOM_DEPTH / 2 + .4),
    doorLocal(index, door) {
      const room = rooms[index], p = plan[index], x = doorPositions(p)[door];
      if (room.bend && correctDoor(p, door)) return { side: room.bend, x: room.bend * room.width / 2, z: BEND_Z, width: doorWidth(p) };
      return { side: 0, x, z: -ROOM_DEPTH / 2, width: doorWidth(p) };
    },
    nearBounds(index) {
      return union([index - 1, index, index + 1].filter(i => i >= 0 && i <= ROOM_COUNT));
    }
  };
}

// Place chests independently of the hidden key/reward slot. A mandatory key
// may be in either space; optional supplies draw the player into the side room.
export function shojiChestLayout(plan, annex) {
  if (!annex) return [[-1.40, -1.1], [1.40, .20], [-1.40, 1.15]].map(([x, z]) =>
    ({ x, z, targetX: x, targetZ: z + .56 }));
  const x = annex.side * (annex.inner + annex.width - 1.05);
  const approach = annex.side * (annex.inner + annex.width - 1.90);
  return [-1.5, 0, 1.5].map((z, slot) => plan.mode === 'key' && slot === 0 ?
    { x: -annex.side * 1.10, z: 1.65, targetX: -annex.side * 1.10, targetZ: 2.21 } :
    { x, z, targetX: approach, targetZ: z });
}
