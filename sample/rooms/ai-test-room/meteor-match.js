import { EntityObject } from 'metaroom/world/entity/entity-object.js';

// Rules of the meteor game. Players strike in turn, once per round, while a comet circles a ring.
// The comet and the target follow from the time alone, so nothing is sent while they move.
export const ROUNDS = 10;
export const AI_ID = 'ai-companion';
const SWAY = 0.3, SWAY_RATE = 1.3; // from round 3 the comet speeds up and slows down
const STEP = 1 / 30;
const LATENCY = 1; // seconds a strike may lag behind the moment the player saw

const apart = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const speedOf = round => (1.55 + round * 0.24) * (round % 2 ? -1 : 1);
const isFever = round => round === 4 || round === ROUNDS - 1;
// Two laps of the comet
const turnLength = round => Math.PI * 4 / Math.abs(speedOf(round));

export class MeteorMatch extends EntityObject {
  // nextAt: when the turn ends by itself (the AI strikes then, a silent player misses); null when playing alone
  // results: id -> { round: 'perfect' | 'hit' | 'graze' | 'miss' } / last: the latest strike, for effects
  static state = {
    phase: 'idle', round: 0, players: [], scores: {}, streaks: {}, results: {}, struck: [], winner: null,
    startedAt: 0, roundAt: 0, startAngle: 0, nextAt: null, strikes: 0, last: null
  };
  static actions = {
    start: { accepts: value => typeof value?.ai === 'boolean', reach: 4 },
    strike: { accepts: value => Number.isInteger(value?.round) && Number.isFinite(value.at), reach: 4 },
    seatAI: { accepts: value => typeof value === 'boolean', reach: Infinity }
  };

  get turn() {
    const { phase, players, struck } = this.state;
    return phase === 'playing' ? players.find(id => !struck.includes(id)) ?? null : null;
  }
  get fever() { return this.state.phase === 'playing' && isFever(this.state.round); }
  get direction() { return Math.sign(speedOf(this.state.round)); }

  cometAt(time) {
    const { round, startedAt, roundAt, startAngle } = this.state;
    const sway = round < 2 ? 0
      : SWAY / SWAY_RATE * (Math.cos(SWAY_RATE * (roundAt - startedAt)) - Math.cos(SWAY_RATE * (time - startedAt)));
    return startAngle + speedOf(round) * (time - roundAt + sway);
  }
  // From round 3 the target drifts back and forth, wider each phase.
  targetAt(time) {
    const { round, startedAt } = this.state;
    const drift = round < 2 ? 0 : round < 6 ? 0.18 : 0.3;
    return (round * 2.399 + 1.1) % (Math.PI * 2) + Math.sin((time - startedAt) * 0.7) * drift;
  }
  // Half width of the target. A player far behind the leader from round 6 gets a wider one.
  widthFor(id) {
    const { round, players, scores } = this.state;
    const width = Math.max(0.34 - round * 0.018, 0.17);
    if (players.length < 2 || round < 5) return width;
    const top = Math.max(...players.map(player => scores[player]));
    return top - (scores[id] ?? 0) >= 150 ? width * 1.45 : width;
  }

  start(_player, { ai }) {
    const { state } = this;
    if (state.phase === 'playing') return;
    Object.assign(state, {
      phase: 'playing', round: 0, players: [], scores: {}, streaks: {}, results: {}, struck: [], winner: null, last: null,
      startedAt: this.world.time, roundAt: this.world.time, startAngle: -Math.PI / 2
    });
    for (const { id } of this.world.players) this.seat(id);
    if (ai) this.seat(AI_ID);
    this.beginTurn();
  }
  seat(id) {
    this.state.players.push(id);
    this.state.scores[id] = 0;
    this.state.streaks[id] = 0;
    this.state.results[id] = {};
  }
  beginTurn() {
    const { state } = this;
    const now = this.world.time, end = now + turnLength(state.round);
    state.nextAt = state.players.length < 2 ? null : this.turn === AI_ID ? this.aiTime(now, end) : end;
  }
  // The AI aims a little off the centre, differently each round.
  aiTime(now, end) {
    const aim = this.widthFor(AI_ID) * Math.sin((this.state.round + 1) * 2.17) * 1.04;
    let best = end, error = Infinity;
    for (let at = now + 0.25; at < end; at += STEP) {
      const off = apart(this.cometAt(at), this.targetAt(at) + aim);
      if (off < error) { best = at; error = off; }
      if (error < 0.06 && off > error) break; // the first pass
    }
    return best;
  }

  strike({ id }, { round, at }) {
    if (this.turn !== id || round !== this.state.round) return;
    this.judge(id, Math.abs(this.world.time - at) < LATENCY ? at : this.world.time);
  }
  judge(id, at, silent = false) {
    const { state } = this;
    const width = this.widthFor(id), angle = this.cometAt(at), off = apart(angle, this.targetAt(at));
    const kind = silent ? 'miss' : off <= width * 0.35 ? 'perfect' : off <= width ? 'hit' : off <= width * 1.6 ? 'graze' : 'miss';
    let points = 0;
    if (kind === 'perfect' || kind === 'hit') {
      points = Math.round(100 * (1 - off / width)) + state.streaks[id]++ * 15 + (kind === 'perfect' ? 50 : 0);
    } else if (kind === 'graze') points = 10; // a near miss keeps the streak
    else state.streaks[id] = 0;
    if (this.fever) points *= 2;
    state.scores[id] += points;
    state.results[id][state.round] = kind;
    state.struck.push(id);
    state.last = { n: ++state.strikes, id, kind, points, fever: this.fever, angle, at: this.world.time };
    this.next();
  }
  next() {
    const { state } = this;
    if (this.turn === null) {
      if (state.round + 1 >= ROUNDS) return this.finish();
      const angle = this.cometAt(this.world.time) % (Math.PI * 2);
      Object.assign(state, { round: state.round + 1, struck: [], startAngle: angle, roundAt: this.world.time });
    }
    this.beginTurn();
  }
  finish() {
    const { state } = this;
    const top = Math.max(...state.players.map(id => state.scores[id]));
    const leaders = state.players.filter(id => state.scores[id] === top);
    Object.assign(state, { phase: 'finished', winner: leaders.length === 1 ? leaders[0] : 'draw', nextAt: null });
  }
  awake() { return this.state.nextAt !== null && this.world.time >= this.state.nextAt; }
  tick() { this.judge(this.turn, this.state.nextAt, this.turn !== AI_ID); }

  // The Host's screen seats its companion, and takes the seat away when it goes elsewhere.
  seatAI(_player, seated) {
    const { state } = this;
    if (state.phase !== 'playing' || state.players.includes(AI_ID) === seated) return;
    if (!seated) return this.playerLeft({ id: AI_ID });
    this.seat(AI_ID);
    this.beginTurn();
  }
  playerLeft({ id }) {
    const { state } = this;
    if (!state.players.includes(id)) return;
    const turn = this.turn;
    state.players = state.players.filter(other => other !== id);
    state.struck = state.struck.filter(other => other !== id);
    for (const table of [state.scores, state.streaks, state.results]) delete table[id];
    if (!state.players.some(other => other !== AI_ID)) Object.assign(state, { phase: 'idle', nextAt: null });
    else if (state.phase === 'playing' && (turn === id || state.players.length < 2)) this.next();
  }
}
