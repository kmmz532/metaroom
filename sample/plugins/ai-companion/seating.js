import { clearLine, findPath, isFree } from './path.js';
import { seatFront } from 'metaroom/player/sitting.js';
import { withinBoundsXZ } from 'metaroom/physics/collision.js';

const dist = (p, s) => Math.hypot(p.x - s.x, p.z - s.wz);
const NEARBY = 12;
const NEGATED = /ないで|なくて|たくない|座らず|\b(?:don't|do not|not)\b/i;
export const sequenceRequest = /してから|したら|座ったら|座ってから|その後|次に|\bthen\b|\bafter\b/i;

export function readSeatOrder(text) {
  const plain = text.trim();
  if (NEGATED.test(plain) || sequenceRequest.test(plain)) return null;
  if (/(?:立って|立ち上がって)(?:みて|ね|くれる|ください|ほしい)?[。！!？?]*$|\bstand up(?: please)?[.!?]*$/i.test(plain))
    return { tool: 'stand', args: {} };
  // Requests, not observations/questions about whether a chair exists.
  if (/(?:座|すわ)って(?:みて|休んで(?:て)?|ね|くれる|くれない|ください|ほしい|いいよ)?[。！!？?]*$|\bsit (?:down|on (?:the |a )?(?:bench|chair))(?: please)?[.!?]*$/i.test(plain) ||
      /(?:ベンチ|椅子|いす|イス|ソファ).{0,10}(?:座|すわ)ろう[。！!？?]*$|(?:一緒|隣).{0,4}(?:座|すわ)ろう[。！!？?]*$/.test(plain)) {
    if (/(?:私|僕|俺|自分)が.{0,10}(?:座|すわ)って|(?:座|すわ)って(?:も|る)いい|(?:座|すわ)ってる/.test(plain)) return null;
    return { tool: 'sit', args: /ベンチ|\bbench\b/i.test(plain) ? { target: 'bench' } : {} };
  }
  return null;
}

// Keep a single approach position for pathfinding, the sitting animation and rising.
export function seatApproach(seat, world) {
  for (const approachDistance of [seat.approachDistance ?? .42, .55, .65, .8, .95]) {
    const candidate = { ...seat, approachDistance };
    const front = seatFront(candidate);
    if (withinBoundsXZ(front, world.bounds) && isFree(front, world.boxes, .22)) return { seat: candidate, front };
  }
  return null;
}

export function chooseSeat(seats, from, speaker, world, { occupied = () => false, target = 'any' } = {}) {
  const center = speaker ?? from;
  const candidates = seats.filter(seat => (target !== 'bench' || seat.kind === 'bench') && !occupied(seat) && dist(center, seat) <= NEARBY)
    .sort((a, b) => dist(center, a) - dist(center, b) || dist(from, a) - dist(from, b));
  for (const seat of candidates) {
    const approach = seatApproach(seat, world);
    if (!approach) continue;
    const { front } = approach;
    const done = p => Math.hypot(p.x - front.x, p.z - front.z) <= .16 && clearLine(p, front, world.boxes, .22);
    if (findPath(from, front, { ...world, done })) return approach.seat;
  }
  return null;
}

export function nearbySeats(seats, center, occupied = () => false) {
  const nearby = seats.filter(seat => dist(center, seat) <= NEARBY);
  const benches = nearby.filter(seat => seat.kind === 'bench');
  return { count: nearby.length, available: nearby.filter(seat => !occupied(seat)).length,
    benches: benches.length, freeBenches: benches.filter(seat => !occupied(seat)).length };
}
