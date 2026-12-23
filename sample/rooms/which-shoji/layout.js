import { placeRoomChain } from '../night-hotel/world-map.js';
// Shared dimensions; each visit gets its own reproducible puzzle plan.
export const SHOJI_ROOM = 'which-shoji';
export const SHOJI_ORIGIN = Object.freeze({ x: -80, z: -10 });
export const ROOM_WIDTH = 8.4;
export const ROOM_DEPTH = 7.2;
export const DOOR_WIDTH = 1.54;
export const DOOR_X = Object.freeze([-2.65, 0, 2.65]);
export const WIDE_DOOR_X = Object.freeze([-3.28, -1.64, 0, 1.64, 3.28]);
export const WIDE_DOOR_WIDTH = 1.16;
export const CRESTS = Object.freeze(['moon', 'snow', 'flower']);
export const EXTRA_CRESTS = Object.freeze(['bamboo', 'wave']);
export const CREST_LABELS = Object.freeze({ moon: '月', snow: '雪', flower: '花', bamboo: '竹', wave: '波' });
export const ROOM_COUNT = 100;
export const ROOM_TYPES = Object.freeze(['guest', 'hall', 'tea', 'corridor', 'old', 'bath']);
const chapter = (id, color, intensity, presence, wrongSeconds, types) =>
  Object.freeze({ id, color, intensity, presence, wrongSeconds, types: Object.freeze(types) });
export const CHAPTERS = Object.freeze([
  chapter('front', 0xffcf91, 3.6, 'figure', 1.9, [...ROOM_TYPES]),
  chapter('garden', 0xc3dfeb, 3.2, 'figure', 2.2, ['corridor', 'gallery', 'tea', 'guest', 'gallery', 'hall']),
  chapter('old', 0xe9bb8a, 2.6, 'hands', 2.6, ['old', 'store', 'guest', 'tea', 'old', 'gallery']),
  chapter('bath', 0xb0dfd6, 2.8, 'hands', 2.8, ['bath', 'corridor', 'bath', 'store', 'tea', 'old']),
  chapter('sealed', 0xe49d82, 2.1, 'mask', 3.3, ['store', 'old', 'gallery', 'hall', 'corridor', 'guest'])
]);
export const chapterAt = index => CHAPTERS[Math.max(0, Math.min(CHAPTERS.length - 1, Math.floor(index / 20)))];
const mazeRooms = new Set([5, 16, 28, 38, 58, 68, 88]);
const mazeRoom = index => mazeRooms.has(index);
const roomType = index => index === 0 ? 'reception' : mazeRoom(index) ? 'maze' :
  chapterAt(index).types[(index - 1) % chapterAt(index).types.length];
const puzzleRule = index => index >= 80 ? (index % 3 !== 2 ? 'missing' : 'match') :
  index >= 40 && index % 3 === 1 ? 'missing' : 'match';
// Independent RNG for new gameplay features, preserving old crest solutions and checkpoint seeds.
const gameplayRoll = (seed, index, salt) => {
  let value = (seed ^ Math.imul(index + 1, 0x9e3779b1) ^ salt) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
};
export const isChaseRoom = index => (index >= 33 && index <= 35) || (index >= 50 && index <= 54) || (index >= 73 && index <= 75);
function gameplayFor(seed, index) {
  const safe = index === 0 || index % 10 === 0;
  const chase = isChaseRoom(index);
  const roll = gameplayRoll(seed, index, 17);
  // Frequent crest puzzles, with guaranteed introductions to the new sequence rooms.
  const sequenceIntro = [12, 26, 42, 62, 82, 94].includes(index);
  const mode = safe || chase || mazeRoom(index) ? 'passage' : index === 1 || index === 99 ? 'key' :
    index === 2 || sequenceIntro ? 'puzzle' : roll < .50 ? 'passage' : roll < .74 ? 'key' : 'puzzle';
  let threat = null;
  if (chase) threat = 'chase';
  else if (index === 3) threat = 'procession';
  else if (index === 99) threat = 'echo';
  else if (!safe && index > 3 && !mazeRoom(index) &&
      (index % 10 === 3 || index % 10 === 7 ? gameplayRoll(seed, index, 211) < .65 : gameplayRoll(seed, index, 211) < .12)) {
    const roll = gameplayRoll(seed, index, 119);
    threat = index >= 20 && roll < .32 ? 'echo' : roll < .65 ? 'listener' : 'procession';
  }
  // Harmless unease breaks the association between a flickering lantern and a guaranteed attack.
  const unease = index > 3 && !safe && !threat && !mazeRoom(index) && mode === 'passage' && gameplayRoll(seed, index, 229) < .18;
  return { mode, threat, unease, loot: mode !== 'key' && !threat && !safe && !chase && !mazeRoom(index) && (index === 2 || gameplayRoll(seed, index, 57) < .72), amulet: safe && !chase && index % 20 === 10, keySlot: Math.floor(gameplayRoll(seed, index, 41) * 3) };
}
export const HARD_CHECKPOINTS = Object.freeze([21, 51, 81]);
export const canBlackoutRoom = (plan, index) => Boolean(plan && index > 2 && !HARD_CHECKPOINTS.includes(index + 1) && plan.threat !== 'chase');
export const CHECKPOINTS = Object.freeze(Array.from({ length: 9 }, (_, i) => 11 + i * 10));
export const roomNumber = index => String(index + 1).padStart(3, '0');
const digits = '零壱弐参肆伍陸漆捌玖';
export const kanjiNumber = number => String(number).replace(/\d/g, digit => digits[Number(digit)]);
export const roomKanji = index => daijiNumber(index + 1);
export function daijiNumber(number) {
  if (number === 100) return '百';
  if (number < 10) return digits[number];
  const tens = Math.floor(number / 10), ones = number % 10;
  return (tens === 1 ? '' : digits[tens]) + '拾' + (ones ? digits[ones] : '');
}
export const doorPositions = room => room.crests.length === 5 ? WIDE_DOOR_X : DOOR_X;
export const doorWidth = room => room.crests.length === 5 ? WIDE_DOOR_WIDTH : DOOR_WIDTH;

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
    // Keep the old crest RNG and the final exit's identity. The extra stage-game
    // stream chooses new sequence puzzles independently of geometry and difficulty.
    const clueSide = random() < .5 ? -1 : 1;
    const gameplay = gameplayFor(seed, index);
    const sequence = gameplay.mode === 'puzzle' && index >= 12 &&
      ([12, 26, 42, 62, 82, 94].includes(index) || gameplayRoll(seed, index, 193) < (index >= 60 ? .55 : .28));
    const rule = sequence ? 'sequence' : puzzleRule(index);
    const wide = sequence && index >= 26;
    const choices = wide ? [...crests, ...EXTRA_CRESTS] : [...crests];
    // Every door of the reception leads on. The rooms line up, so the aligned door is the middle one.
    const anyDoor = index === 0;
    if (anyDoor) {
      const at = choices.indexOf(clue);
      [choices[1], choices[at]] = [choices[at], choices[1]];
    }
    // Shuffle five choices without changing the original three-choice stream.
    if (wide) for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(gameplayRoll(seed, index, 310 + i) * (i + 1));
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }
    const other = choices.filter(crest => crest !== clue);
    const first = sequence ? other[Math.floor(gameplayRoll(seed, index, 319) * other.length)] : null;
    const remaining = other.filter(crest => crest !== first);
    const order = sequence ? (wide && index >= 62 ? [first, remaining[Math.floor(gameplayRoll(seed, index, 320) * remaining.length)], clue] : [first, clue]) : [clue];
    return Object.freeze({
      name, ...gameplay, anyDoor, clue, rule, order: Object.freeze(order),
      clues: Object.freeze(rule === 'sequence' ? order : rule === 'missing' ? crests.filter(crest => crest !== clue) : [clue]),
      crests: Object.freeze(choices), clueSide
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
// Keep only the union of nearby rooms, even if party members split up.
export function partyRoomWindow(indices, start = 0) {
  return [...new Set(indices.flatMap(index => roomWindow(index, start)))].sort((a, b) => a - b);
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
  return Boolean(room.anyDoor) || room.crests[index] === room.clue;
}

// Partition pieces leave exactly the three prescribed door openings.
export function partitionSpans(positions = DOOR_X, width = DOOR_WIDTH) {
  let left = -ROOM_WIDTH / 2;
  const spans = [];
  for (const x of positions) {
    spans.push([left, x - width / 2]);
    left = x + width / 2;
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

// A presence walks from the rearmost member's room to the encounter's room, and back on odd passes.
export function presencePlace({ room, from = room, time, duration, pass = 0 }) {
  const count = room - from + 1, passed = Math.max(0, Math.min(1, time / duration));
  const along = (pass % 2 ? 1 - passed : passed) * count;
  const step = Math.min(count - 1, Math.floor(along));
  return { room: from + step, fraction: along - step };
}

// Shared geometry for pursuit obstacles and creature navigation.
export function pursuitScreens(plan) {
  const spacing = .85 + plan.keySlot * .2;
  return [[plan.clueSide, spacing], [-plan.clueSide, -spacing]];
}

// Keep puzzle numbering independent from physical placement.
export function createShojiRoomChain(plan) {
  return placeRoomChain(Array.from({ length: plan.length + 1 }, (_, index) => ({
    centre: roomCentre(index), width: ROOM_WIDTH, depth: ROOM_DEPTH,
    entryX: 0, exitX: plan[index] ? doorPositions(plan[index])[plan[index].crests.indexOf(plan[index].clue)] : 0,
    mirror: plan[index]?.clueSide ?? 1, turn: mazeRoom(index)
  })), { origin: { x: SHOJI_ORIGIN.x, z: SHOJI_ORIGIN.z + ROOM_DEPTH / 2 } });
}
