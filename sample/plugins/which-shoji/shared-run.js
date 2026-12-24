import { EntityObject } from 'metaroom';
import { createShojiRun } from './game.js';
import { judgeShojiAct, SHOJI_ACTS } from './act.js';

export const SHARED_RUN = 'which-shoji.run';
// The clocks inside the run are published this often; every other change is published at once.
const CLOCK_SECONDS = .25;
const RESULTS = 8;
const RESULT_SECONDS = 2;

const count = value => Number.isInteger(value) && value >= 0;
const same = (run, state) => run && state && run.seed === state.seed && run.start === state.start && run.difficulty === state.difficulty;

// The run of the ryokan shared by the party. The host advances its own run, and the object publishes it.
// A guest applies its own action to a copy at once, and the host's published run replaces the outcome.
//
//   run():            the run of this screen, or null
//   authority():      whether this screen advances the run
//   seat(playerId):   the id of a member inside the run. The host is 'local'
//   together(id):     whether that member plays with others
export class SharedShojiRun extends EntityObject {
  static state = { progress: null, results: [] };
  static actions = {
    act: {
      reach: Infinity, when: () => false,
      accepts: value => Boolean(value) && SHOJI_ACTS.includes(value.kind) &&
        ['room', 'index', 'seed', 'start', 'n'].every(key => count(value[key]))
    }
  };
  #screen; #draft = null; #published = ''; #publishedAt = 0; #waiting = [];
  constructor(screen) {
    super();
    this.#screen = screen;
  }

  // Shared rules draw from the shared seed; the host's own clock runs outside them.
  #ruling = false;
  create(seed, start, difficulty) {
    return createShojiRun(seed, start, difficulty, () => this.#ruling ? this.world.random() : Math.random());
  }
  // Brings `run` to the published progress, with its clocks moved to the present. Returns the run, or null
  restore(run, progress = this.state.progress) {
    if (!progress) return null;
    const target = same(run, progress) ? run : this.create(progress.seed, progress.start, progress.difficulty);
    if (!target.applySnapshot(progress)) return null;
    target.advance(Math.max(0, Math.min(1, this.world.time - progress.time)));
    return target;
  }

  act(player, value) {
    const { run: own, world, authority, seat, together } = this.#screen;
    const host = authority();
    const run = host ? own() : this.#draft = this.restore(this.#draft);
    if (!run || run.seed !== value.seed || run.start !== value.start) return this.refuse('object.unavailable');
    const id = seat(player.id);
    const actor = { id, position: player.position, covered: player.at('shoji.covered') !== null };
    this.#ruling = true;
    try {
      const result = judgeShojiAct(run, world, actor, value, { cooperative: together(id), ownDoors: host });
      if (!result) return this.refuse('object.unavailable');
      this.#publish(run);
      this.#record(player.id, value, result);
    } finally {
      this.#ruling = false;
    }
  }
  // Host only: an action of the companion, which is not a player.
  actAs(actor, value) {
    const run = this.#screen.run();
    const result = judgeShojiAct(run, this.#screen.world, actor, value, { cooperative: true });
    if (result) this.#waiting.push([actor.id, value, result]);
    return Boolean(result);
  }

  awake() { return this.#screen.authority() && Boolean(this.#screen.run() || this.state.progress); }
  tick() {
    const run = this.#screen.run();
    if (!run) { this.state.progress = null; this.#published = ''; this.#waiting = []; return; }
    if (this.#mark(run) !== this.#published || this.#waiting.length || !run.complete && !run.failure && this.world.time - this.#publishedAt >= CLOCK_SECONDS) this.#publish(run);
    for (const entry of this.#waiting.splice(0)) this.#record(...entry);
  }
  #mark(run) {
    const { encounter: e } = run;
    return JSON.stringify([run.seed, run.start, run.difficulty, run.next, run.complete, run.failure, run.checkpoint, run.wards, run.fallen, e && [e.room, e.kind, e.phase, e.pass]]);
  }
  #publish(run) {
    this.state.progress = { ...run.snapshot(), time: this.world.time };
    this.#published = this.#mark(run);
    this.#publishedAt = this.world.time;
  }
  #record(by, { kind, room, index, n }, { detail }) {
    const { time } = this.world;
    this.state.results = [...this.state.results.filter(result => time - result.time < RESULT_SECONDS),
      { by, n, kind, room, index, detail, time }].slice(-RESULTS);
  }

  // The results that this screen has not shown yet. A correction from the host does not show one again.
  #seen = new Map();
  newResults() {
    return this.state.results.filter(({ by, n, time }) => {
      if (n <= (this.#seen.get(by) ?? -1)) return false;
      this.#seen.set(by, n);
      return this.world.time - time < RESULT_SECONDS;
    });
  }
}
