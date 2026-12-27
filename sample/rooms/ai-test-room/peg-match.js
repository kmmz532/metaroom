import { EntityObject } from 'metaroom/world/entity/entity-object.js';

// Rules and physics of Peg Drop. Players drop one marble in turn until everyone has dropped ROUNDS of them.
// The slot is decided when the marble is dropped; the screens then show it falling.

export const W = 1.6;
export const H = 1.8;
export const SLOT_H = 0.18;
export const PEG_R = 0.035;
export const MARBLE_R = 0.05;
const GRAVITY = 5.5;
const RESTITUTION = 0.4;
export const TICK = 1 / 240;
const MAX_TICKS = 240 * 12;
export const ROUNDS = 5;
export const TURN_LIMIT = 30; // seconds; a player who does not drop in time leaves the match
export const AI_ID = 'ai-companion';
export const SLOTS = [0, 1, 2, 0, 2, 1, 0];
export const DROP_POINTS = [-0.6, -0.3, 0, 0.3, 0.6];
export const SLOT_W = W / SLOTS.length;
export const slotU = i => -W / 2 + (i + 0.5) * SLOT_W;
const slotOf = u => Math.min(SLOTS.length - 1, Math.max(0, Math.floor((u + W / 2) / SLOT_W)));

// Pegs in alternating rows: seven in even rows, six in odd rows.
export const PEGS = (() => {
  const pegs = [];
  const rowGap = (H - 0.2 - SLOT_H - 0.15) / 7;
  for (let r = 0; r < 7; r++) {
    const v = H - 0.2 - r * rowGap;
    const even = r % 2 === 0;
    for (let k = 0; k < (even ? 7 : 6); k++) pegs.push({ u: (even ? k - 3 : k - 2.5) * 0.22, v });
  }
  return pegs;
})();

// Small seeded generator (mulberry32), so the same seed always gives the same bounces.
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createMarble(aimIndex, seed) {
  const rand = seededRandom(seed);
  return { u: DROP_POINTS[aimIndex], v: H - 0.02, vu: (rand() - 0.5) * 0.08, vy: 0, ticks: 0, rand };
}

// One fixed physics tick. Returns true once the marble has landed.
export function stepMarble(m) {
  m.vy -= GRAVITY * TICK;
  m.u += m.vu * TICK;
  m.v += m.vy * TICK;
  if (m.u < -W / 2 + MARBLE_R) {
    m.u = -W / 2 + MARBLE_R;
    m.vu = Math.abs(m.vu) * 0.5;
  } else if (m.u > W / 2 - MARBLE_R) {
    m.u = W / 2 - MARBLE_R;
    m.vu = -Math.abs(m.vu) * 0.5;
  }
  const minD = PEG_R + MARBLE_R;
  for (const p of PEGS) {
    const dx = m.u - p.u, dy = m.v - p.v;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minD * minD || d2 < 1e-9) continue;
    const d = Math.sqrt(d2);
    const nx = dx / d, ny = dy / d;
    m.u = p.u + nx * minD;
    m.v = p.v + ny * minD;
    const vn = m.vu * nx + m.vy * ny;
    if (vn < 0) {
      m.vu -= (1 + RESTITUTION) * vn * nx;
      m.vy -= (1 + RESTITUTION) * vn * ny;
      m.vu += (m.rand() - 0.5) * 0.3;
      m.vy *= 0.92;
    }
  }
  m.ticks++;
  if (m.v <= SLOT_H + MARBLE_R) {
    m.v = SLOT_H + MARBLE_R;
    return true;
  }
  return m.ticks >= MAX_TICKS;
}

function simulateSlot(aimIndex, seed) {
  const m = createMarble(aimIndex, seed);
  while (!stepMarble(m));
  return slotOf(m.u);
}

export class PegMatch extends EntityObject {
  // drops: id -> marbles dropped so far / last: the latest drop, for the screens to show
  static state = { players: [], scores: {}, drops: {}, seed: 0, turnEnds: 0, count: 0, last: null, ended: false };
  static actions = {
    start: { accepts: value => typeof value?.ai === 'boolean', reach: 4 },
    drop: { accepts: value => Number.isInteger(value) && value >= 0 && value < DROP_POINTS.length, reach: 4 },
    dropForAI: { reach: Infinity },
    end: { reach: Infinity }
  };

  get total() { return this.state.players.length * ROUNDS; }
  get dropped() { return Object.values(this.state.drops).reduce((sum, n) => sum + n, 0); }
  // The first player with the fewest drops, or null when no match is running
  get turn() {
    const { players, drops, ended } = this.state;
    if (ended || !players.length) return null;
    const least = Math.min(...players.map(id => drops[id]));
    return least < ROUNDS ? players.find(id => drops[id] === least) : null;
  }

  start(_player, { ai }) {
    if (this.turn !== null) return;
    const players = this.world.players.map(({ id }) => id);
    if (ai) players.push(AI_ID);
    const zero = () => Object.fromEntries(players.map(id => [id, 0]));
    Object.assign(this.state, { players, scores: zero(), drops: zero(), last: null, ended: false });
    this.beginTurn();
  }
  // Every drop has its own bounces.
  beginTurn() {
    this.state.seed = Math.floor(this.world.random() * 4294967296);
    this.state.turnEnds = this.world.time + TURN_LIMIT;
  }
  drop({ id }, aim) {
    const { state } = this;
    if (this.turn !== id) return;
    const slot = simulateSlot(aim, state.seed);
    state.drops[id]++;
    state.scores[id] += SLOTS[slot];
    state.last = { n: ++state.count, id, aim, seed: state.seed, slot, at: this.world.time };
    this.beginTurn();
  }
  // The AI previews each drop point and takes the best slot. Ties go to the centre drop point.
  dropForAI() {
    if (this.turn !== AI_ID) return;
    const value = DROP_POINTS.map((_, aim) => SLOTS[simulateSlot(aim, this.state.seed)]);
    const aims = DROP_POINTS.map((_, aim) => aim)
      .sort((a, b) => value[b] - value[a] || Math.abs(a - 2) - Math.abs(b - 2));
    this.drop({ id: AI_ID }, aims[0]);
  }
  // The Host's screen decides how long to wait for the AI, and nobody waits in a match of one.
  awake() {
    const { turn } = this;
    return turn !== null && turn !== AI_ID && this.state.players.length > 1 && this.world.time >= this.state.turnEnds;
  }
  tick() { this.playerLeft({ id: this.turn }); }
  end() { if (this.turn !== null) this.state.ended = true; }
  playerLeft({ id }) {
    const { state } = this;
    if (!state.players.includes(id)) return;
    state.players = state.players.filter(other => other !== id);
    delete state.scores[id];
    delete state.drops[id];
    state.turnEnds = this.world.time + TURN_LIMIT;
    if (!state.players.some(other => other !== AI_ID)) state.players = [];
  }
}
