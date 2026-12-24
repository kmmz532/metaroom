// A game whose run is advanced by the host, shared through context.entities.
//
// The host keeps its own run, and the object publishes the progress. A guest may apply its own action to a
// copy of the run at once; the progress published by the host then replaces the outcome.
//
//   class SharedMyGame extends SharedGame { static actions = { ... } }
//   authority():       whether this screen advances the run
//   snapshot():        the progress of the host's run as JSON data, or null outside the game
//   mark():            text that changes whenever the progress must be sent at once (optional)
//   clock:             seconds between publications of progress that only follows time (optional)
//
// Results are short notices such as "found an item". Every screen shows each of them once.
import { EntityObject } from 'metaroom';

const RESULTS = 12;
const RESULT_SECONDS = 2;

export class SharedGame extends EntityObject {
  static state = { progress: null, results: [] };
  #game; #ruling = false; #touched = false; #published = ''; #publishedAt = 0; #waiting = []; #announced = 0;
  #seen = new Map();

  constructor({ authority, snapshot, mark = () => '', clock = Infinity }) {
    super();
    this.#game = { authority, snapshot, mark, clock };
  }

  // For the chance inside a run. Actions draw from the seed shared by all screens.
  random = () => this.#ruling ? this.world.random() : Math.random();
  // Runs an action of the subclass, so that random() is the shared one.
  ruling(action) {
    this.#ruling = true;
    try { return action(); } finally { this.#ruling = false; }
  }

  // Inside an action: replaces the progress and adds a result. n counts the actions of that member
  publish(progress = this.#game.snapshot()) {
    this.state.progress = progress && { ...progress, publishedAt: this.world.time };
    this.#published = this.#game.mark();
    this.#publishedAt = this.world.time;
    this.#touched = false;
  }
  record(by, n, result) {
    const { time } = this.world;
    this.state.results = [...this.state.results.filter(({ at }) => time - at < RESULT_SECONDS),
      { ...result, by, n, at: time }].slice(-RESULTS);
  }

  // Host only, outside an action: publishes the progress, or tells a result, at the next tick.
  touch() { this.#touched = true; }
  announce(host, result) { this.#waiting.push([`host:${host}`, ++this.#announced, result]); }

  awake() {
    const { authority, snapshot } = this.#game;
    return authority() && Boolean(this.#touched || this.#waiting.length || this.state.progress || snapshot());
  }
  tick() {
    const { mark, clock, snapshot } = this.#game;
    const ended = this.state.progress && !snapshot();
    if (this.#touched || ended || mark() !== this.#published || this.world.time - this.#publishedAt >= clock) this.publish();
    for (const entry of this.#waiting.splice(0)) this.record(...entry);
  }

  // Seconds since the progress was published, to move its clocks to the present.
  age(progress) { return Math.max(0, Math.min(1, this.world.time - progress.publishedAt)); }
  // The results that this screen has not shown yet. A correction from the host does not show one again.
  newResults() {
    const before = new Map(this.#seen);
    return this.state.results.filter(({ by, n, at }) => {
      if (n <= (before.get(by) ?? -1)) return false;
      this.#seen.set(by, Math.max(n, this.#seen.get(by) ?? -1));
      return this.world.time - at < RESULT_SECONDS;
    });
  }
}
