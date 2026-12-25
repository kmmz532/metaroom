// Shared state of the simple exhibits in ai-test-room: modes that cycle and
// switches that toggle. context.entities shares and confirms the state;
// exhibits only bind a render callback and call cycle/toggle.
import { EntityObject } from 'metaroom/world/entity/entity-object.js';

export const SHARED_EXHIBITS = {
  'weather-dome': { weather: 0, wind: 0, precipitating: true },
  aquarium: { theme: 0, current: 0, feeding: false },
  'globe-browser': { season: 0, city: 0, spinning: true },
  'tidal-orrery': { mode: 0, forward: true },
  'reading-lamp': { on: true },
  science: { optics: 0, fieldReversed: false, relief: 0, drawingHeld: false,
    pendulumPhase: false, harmonic: 0, wavePaused: false, harmonograph: 0,
    moire: 0, alias: 0, tapestry: 0 },
  diary: { page: 0 },
  'new-year-tree': { lightMode: 0, snowfall: true },
  workshop: { garden: 0, ripple0: 0, ripple1: 0, ripple2: 0, scene: 0, tempo: 0, lighting: 0 }
};
const RANGES = {
  'weather-dome': { weather: 4, wind: 3 },
  aquarium: { theme: 4, current: 3 },
  'globe-browser': { season: 3, city: 4 },
  'tidal-orrery': { mode: 3 },
  'reading-lamp': {},
  science: { optics: 3, relief: 3, harmonic: 3, harmonograph: 4, moire: 5, alias: 3, tapestry: 3 },
  diary: { page: 3 },
  'new-year-tree': { lightMode: 4 },
  workshop: { garden: 3, ripple0: 4, ripple1: 4, ripple2: 4, scene: 3, tempo: 4, lighting: 3 }
};

class Exhibit extends EntityObject {
  static actions = {
    cycle: { accepts: field => typeof field === 'string', reach: Infinity },
    toggle: { accepts: field => typeof field === 'string', reach: Infinity }
  };
  constructor(ranges) {
    super();
    this.ranges = ranges;
  }
  cycle(_player, field) {
    if (!Object.hasOwn(this.ranges, field)) return this.refuse('object.unavailable');
    this.state[field] = (this.state[field] + 1) % this.ranges[field];
  }
  toggle(_player, field) {
    if (typeof this.state[field] !== 'boolean') return this.refuse('object.unavailable');
    this.state[field] = !this.state[field];
  }
}

export function createSharedExhibits({ entities }) {
  const exhibits = {};
  const bindings = {}; // exhibit id -> [applyState]
  for (const [id, state] of Object.entries(SHARED_EXHIBITS)) {
    const exhibit = exhibits[id] = new Exhibit(RANGES[id]);
    bindings[id] = [];
    entities.place(`ai-test-room.${id}`, exhibit, {
      state, prompts: false,
      onChange: () => { for (const apply of bindings[id]) apply(exhibit.state); }
    });
  }
  return {
    bind(id, applyState) {
      bindings[id].push(applyState);
      applyState(exhibits[id].state);
    },
    cycle: (id, field) => entities.perform(exhibits[id], 'cycle', field),
    toggle: (id, field) => entities.perform(exhibits[id], 'toggle', field),
    state: id => exhibits[id].state
  };
}
