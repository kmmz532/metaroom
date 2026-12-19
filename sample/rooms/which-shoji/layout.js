// The first three rooms are a small, reproducible prototype, not Night Hotel rooms.
export const SHOJI_AREA = 'which-shoji';
export const SHOJI_ORIGIN = Object.freeze({ x: -80, z: -10 });
export const ROOM_WIDTH = 8.4;
export const ROOM_DEPTH = 7.2;
export const DOOR_WIDTH = 1.54;
export const DOOR_X = Object.freeze([-2.65, 0, 2.65]);
export const CRESTS = Object.freeze(['moon', 'snow', 'flower']);
export const CREST_LABELS = Object.freeze({ moon: '月', snow: '雪', flower: '花' });
export const ROOMS = Object.freeze([
  { name: 'guest', clue: 'moon', crests: ['flower', 'moon', 'snow'] },
  { name: 'hall', clue: 'snow', crests: ['snow', 'flower', 'moon'] },
  { name: 'old', clue: 'flower', crests: ['moon', 'snow', 'flower'] }
].map(room => Object.freeze({ ...room, crests: Object.freeze(room.crests) })));
export const roomCentre = index => -ROOM_DEPTH * index;
export const threshold = index => roomCentre(index) - ROOM_DEPTH / 2;
export const roomAt = z => Math.max(0, Math.min(ROOMS.length, Math.floor((ROOM_DEPTH / 2 - z) / ROOM_DEPTH)));
export const SHOJI_BOUNDS = Object.freeze({
  minX: SHOJI_ORIGIN.x - ROOM_WIDTH / 2,
  maxX: SHOJI_ORIGIN.x + ROOM_WIDTH / 2,
  minZ: SHOJI_ORIGIN.z - ROOM_DEPTH * (ROOMS.length + .5),
  maxZ: SHOJI_ORIGIN.z + ROOM_DEPTH / 2
});
export const SPAWN = Object.freeze({ x: SHOJI_ORIGIN.x, z: SHOJI_ORIGIN.z + 2.15 });
export const ENTRY = Object.freeze({ x: SHOJI_ORIGIN.x, z: SHOJI_ORIGIN.z + 3.2 });
export const EXIT = Object.freeze({ x: SHOJI_ORIGIN.x, z: SHOJI_ORIGIN.z + threshold(ROOMS.length) + .4 });

export function correctDoor(room, index) {
  return room.crests[index] === room.clue;
}

// Partition pieces leave exactly the three prescribed door openings.
export function partitionSpans() {
  let left = -ROOM_WIDTH / 2;
  const spans = [];
  for (const x of DOOR_X) {
    spans.push([left, x - DOOR_WIDTH / 2]);
    left = x + DOOR_WIDTH / 2;
  }
  spans.push([left, ROOM_WIDTH / 2]);
  return spans;
}
