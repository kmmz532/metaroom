// Shared dimensions; each visit gets its own reproducible puzzle plan.
export const SHOJI_AREA = 'which-shoji';
export const SHOJI_ORIGIN = Object.freeze({ x: -80, z: -10 });
export const ROOM_WIDTH = 8.4;
export const ROOM_DEPTH = 7.2;
export const DOOR_WIDTH = 1.54;
export const DOOR_X = Object.freeze([-2.65, 0, 2.65]);
export const CRESTS = Object.freeze(['moon', 'snow', 'flower']);
export const CREST_LABELS = Object.freeze({ moon: '月', snow: '雪', flower: '花' });
export const ROOM_COUNT = 100;
export const ROOM_TYPES = Object.freeze(['guest', 'hall', 'tea', 'corridor', 'old', 'bath']);
const chapter = (id, color, intensity, presence, wrongSeconds, types) =>
  Object.freeze({ id, color, intensity, presence, wrongSeconds, types: Object.freeze(types) });
export const CHAPTERS = Object.freeze([
  chapter('front', 0xffcf91, 5.2, 'figure', 1.9, [...ROOM_TYPES]),
  chapter('garden', 0xc3dfeb, 4.9, 'figure', 2.2, ['corridor', 'gallery', 'tea', 'guest', 'gallery', 'hall']),
  chapter('old', 0xe9bb8a, 4.5, 'hands', 2.6, ['old', 'store', 'guest', 'tea', 'old', 'gallery']),
  chapter('bath', 0xb0dfd6, 4.7, 'hands', 2.8, ['bath', 'corridor', 'bath', 'store', 'tea', 'old']),
  chapter('sealed', 0xe49d82, 3.9, 'mask', 3.3, ['store', 'old', 'gallery', 'hall', 'corridor', 'guest'])
]);
export const chapterAt = index => CHAPTERS[Math.max(0, Math.min(CHAPTERS.length - 1, Math.floor(index / 20)))];
const roomType = index => index === 0 ? 'reception' :
  chapterAt(index).types[(index - 1) % chapterAt(index).types.length];
const puzzleRule = index => index >= 80 ? (index % 3 !== 2 ? 'missing' : 'match') :
  index >= 40 && index % 3 === 1 ? 'missing' : 'match';
export const CHECKPOINTS = Object.freeze(Array.from({ length: 9 }, (_, i) => 11 + i * 10));
export const roomNumber = index => String(index + 1).padStart(3, '0');

// A separate deterministic stream makes retrying a seed reproduce the clues.
export function createShojiPlan(seed) {
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  return Object.freeze(Array.from({ length: ROOM_COUNT }, (_, index) => {
    const name = roomType(index);
    const crests = [...CRESTS];
    for (let i = crests.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [crests[i], crests[j]] = [crests[j], crests[i]];
    }
    const clue = crests[Math.floor(random() * crests.length)];
    const rule = puzzleRule(index);
    // Retain the original RNG sequence so existing saved seeds keep their answers.
    const clueSide = random() < .5 ? -1 : 1;
    return Object.freeze({
      name, clue, rule, clues: Object.freeze(rule === 'missing' ? crests.filter(crest => crest !== clue) : [clue]),
      crests: Object.freeze(crests), clueSide
    });
  }));
}
export const ROOMS = createShojiPlan(0);
export const roomCentre = index => -ROOM_DEPTH * index;
export const roomSpawn = index => ({ x: SHOJI_ORIGIN.x, z: SHOJI_ORIGIN.z + roomCentre(index) + 1.7 });
// Keep two preceding rooms and one ahead; allow returning to earlier rooms on demand.
export function roomWindow(index, start = 0) {
  const first = Math.max(start, index - 2), last = Math.min(ROOM_COUNT, index + 1);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}
export const threshold = index => roomCentre(index) - ROOM_DEPTH / 2;
export const roomAt = z => Math.max(0, Math.min(ROOMS.length, Math.floor((ROOM_DEPTH / 2 - z) / ROOM_DEPTH)));
export const SHOJI_BOUNDS = Object.freeze({
  minX: SHOJI_ORIGIN.x - ROOM_WIDTH / 2,
  maxX: SHOJI_ORIGIN.x + ROOM_WIDTH / 2,
  minZ: SHOJI_ORIGIN.z - ROOM_DEPTH * (ROOMS.length + .5),
  maxZ: SHOJI_ORIGIN.z + ROOM_DEPTH / 2
});
export const SPAWN = Object.freeze(roomSpawn(0));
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

export function surfaceAt(x, y, z) {
  if (y > .08) return 'wood';
  const index = roomAt(z), type = ROOMS[index]?.name ?? 'exit';
  if (type === 'bath') return 'stone';
  if (['corridor', 'store', 'exit'].includes(type)) return 'wood';
  return Math.abs(x) < 3.68 && Math.abs(z - roomCentre(index)) < 2.76 ? 'carpet' : 'wood';
}
