// Translate the existing room-local geometry into the seeded, two-dimensional chain.
import { BEND_Z, contains, entryLocal, exitLocal, localToWorld, roomBounds, worldToLocal, progressZ } from '../night-hotel/world-map.js';
import { ROOM_COUNT, ROOM_DEPTH, SHOJI_ORIGIN, createShojiRoomChain, doorPositions, doorWidth, roomCentre, correctDoor } from './layout.js';

export function createShojiSpatialMap(plan) {
  const rooms = createShojiRoomChain(plan);
  const boxes = rooms.map(roomBounds);
  const union = indices => indices.reduce((b, i) => {
    const box = boxes[i];
    if (!box) return b;
    return { minX: Math.min(b.minX, box.minX), maxX: Math.max(b.maxX, box.maxX),
      minZ: Math.min(b.minZ, box.minZ), maxZ: Math.max(b.maxZ, box.maxZ) };
  }, { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity });
  const point = (index, x, z) => localToWorld(rooms[index], { x, z });
  const canonical = (index, at) => point(index, at.x - SHOJI_ORIGIN.x, at.z - SHOJI_ORIGIN.z - roomCentre(index));
  const transformBox = (index, box) => {
    const a = canonical(index, { x: box.minX, z: box.minZ });
    const b = canonical(index, { x: box.maxX, z: box.maxZ });
    return { ...box, minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
      minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
  };
  const locate = position => {
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) return -1;
    // At a shared threshold prefer the next room, as in the original unfolded map.
    for (let i = boxes.length - 1; i >= 0; i--) if (contains(boxes[i], position)) return i;
    return -1;
  };
  const progress = (index, at) => {
    const room = rooms[index];
    return (room.centre + ROOM_DEPTH / 2 - progressZ(room, at)) / ROOM_DEPTH;
  };
  const spawn = index => point(index, rooms[index].entryX, ROOM_DEPTH / 2 - 1.1);
  const bounds = union(rooms.map((_, i) => i));
  return {
    rooms, boxes, bounds, point, canonical, transformBox, locate, progress, spawn, union,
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
