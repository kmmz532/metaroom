import { SharedGame } from './api/shared-game.js';
import { createRun, validSnapshot } from './game.js';

export const SHARED_RUN = 'night-hotel.run';
const HIDDEN = () => false;
const count = value => Number.isInteger(value) && value >= 0;

// The run of the hotel shared by the party.
//
//   run():                      the run of the host, or null
//   authority(), self():        whether this screen advances the run, and its player id
//   judge(run, id, data, at):   decides an action of a member. Returns null or { results }
//   admit(id, at):              host only. Whether the visitor could join the party
//   remove(id):                 host only. Takes a member out
export class SharedHotelRun extends SharedGame {
  static actions = {
    join: { reach: Infinity, when: HIDDEN, accepts: count },
    leave: { reach: Infinity, when: HIDDEN, accepts: count },
    act: {
      reach: Infinity, when: HIDDEN,
      accepts: value => Boolean(value) && typeof value.kind === 'string' && value.kind.length <= 32 &&
        (value.index === undefined || Number.isInteger(value.index)) && ['room', 'seed', 'attempt', 'n'].every(key => count(value[key]))
    },
    knock: {
      reach: Infinity, when: HIDDEN,
      accepts: value => typeof value?.room === 'string' && value.room.length <= 64 && count(value.n) &&
        Number.isFinite(value.x) && Number.isFinite(value.z)
    }
  };
  #screen;
  constructor(screen) {
    super({ authority: screen.authority, snapshot: () => screen.run()?.snapshot() ?? null });
    this.#screen = screen;
  }

  // The published progress as plain data, or null when there is none or it is broken.
  progress() {
    const { progress } = this.state;
    if (!progress) return null;
    const { publishedAt, ...copy } = JSON.parse(JSON.stringify(progress));
    return validSnapshot(copy) ? copy : null;
  }

  join(player, n) {
    const { authority, admit } = this.#screen;
    if (!authority()) return;
    if (admit(player.id, player.position)) this.publish();
    else this.record(player.id, n, { kind: 'join-refused' });
  }
  leave(player) {
    const { authority, run, remove } = this.#screen;
    if (!authority() || !run()) return;
    remove(player.id);
    this.publish();
  }

  // A guest sees what follows from the published progress at once. What only the host knows,
  // such as the contents of a drawer, arrives with its result.
  act(player, { n, ...data }) {
    const { authority, run: own, judge } = this.#screen;
    const host = authority();
    const run = host ? own() : this.#copy();
    if (!run) return;
    const decided = this.ruling(() => judge(run, player.id, data, player.position));
    if (!decided) return;
    this.publish(run.snapshot());
    if (host) for (const result of decided.results) this.record(player.id, n, result);
  }
  #copy() {
    const progress = this.progress();
    if (!progress) return null;
    const run = createRun(progress.seed, progress.party[0][0], progress.start, progress.attempt, progress.difficulty, this.random);
    for (const key of Object.keys(run.state)) delete run.state[key];
    Object.assign(run.state, progress);
    return { ...run, act: run.predict };
  }

  knock(player, { n, room, x, z }) {
    const at = player.position;
    if (at && Math.hypot(at.x - x, at.z - z) <= 2.2) this.record(player.id, n, { kind: 'knock', room, x, z });
  }
}
