import { SharedGame } from '../night-hotel/api/shared-game.js';
import { createShojiRun } from './game.js';
import { judgeShojiAct, SHOJI_ACTS } from './act.js';

export const SHARED_RUN = 'which-shoji.run';

const count = value => Number.isInteger(value) && value >= 0;
const same = (run, state) => run && state && run.seed === state.seed && run.start === state.start && run.difficulty === state.difficulty;
const marked = run => {
  const e = run?.encounter;
  return JSON.stringify(run && [run.seed, run.start, run.difficulty, run.next, run.complete, run.failure, run.checkpoint, run.wards, run.fallen, e && [e.room, e.kind, e.phase, e.pass]]);
};

// The run of the ryokan shared by the party.
//
//   run():            the run of this screen, or null
//   world:            the rooms of this screen
//   authority():      whether this screen advances the run
//   self():           the player id of this screen
//   seat(playerId):   the id of a member inside the run. The host is 'local'
//   together(id):     whether that member plays with others
export class SharedShojiRun extends SharedGame {
  static actions = {
    act: {
      reach: Infinity, when: () => false,
      accepts: value => Boolean(value) && SHOJI_ACTS.includes(value.kind) &&
        ['room', 'index', 'seed', 'start', 'n'].every(key => count(value[key]))
    }
  };
  #screen; #draft = null;
  constructor(screen) {
    super({ authority: screen.authority, clock: .25, mark: () => marked(screen.run()), snapshot: () => screen.run()?.snapshot() ?? null });
    this.#screen = screen;
  }

  create(seed, start, difficulty) { return createShojiRun(seed, start, difficulty, this.random); }
  // Brings `run` to the published progress, with its clocks moved to the present. Returns the run, or null
  restore(run, progress = this.state.progress) {
    if (!progress) return null;
    const target = same(run, progress) ? run : this.create(progress.seed, progress.start, progress.difficulty);
    if (!target.applySnapshot(progress)) return null;
    target.advance(this.age(progress));
    return target;
  }

  act(player, value) {
    const { run: own, world, authority, seat, together } = this.#screen;
    const host = authority();
    const run = host ? own() : this.#draft = this.restore(this.#draft);
    if (!run || run.seed !== value.seed || run.start !== value.start) return this.refuse('object.unavailable');
    const id = seat(player.id);
    const actor = { id, position: player.position, covered: player.at('shoji.covered') !== null };
    const result = this.ruling(() => judgeShojiAct(run, world, actor, value, { cooperative: together(id), ownDoors: host }));
    if (!result) return this.refuse('object.unavailable');
    this.publish(run.snapshot());
    this.record(player.id, value.n, { ...result, kind: value.kind, room: value.room, index: value.index });
  }
  // Host only: an action of the companion, which is not a player.
  actAs(actor, value) {
    const { run, world, self } = this.#screen;
    const result = judgeShojiAct(run(), world, actor, value, { cooperative: true });
    if (!result) return false;
    this.touch();
    this.announce(self(), { ...result, kind: value.kind, room: value.room, index: value.index });
    return true;
  }
}
