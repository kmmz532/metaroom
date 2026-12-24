import { EntityObject } from 'metaroom/world';

export const BASELINE_WORLD_ID = 'v2-baseline';
export const DOOR_ID = 'annex-door';

// Added and removed while the World runs, to verify saving a changing set.
export class Marker extends EntityObject {
  static state = { note: '' };
  static actions = { join: { accepts: id => typeof id === 'string', reach: Infinity } };
  join(_player, id) {
    const base = this.world.object(id);
    if (!base) return this.refuse('object.unavailable');
    this.attachTo(base);
  }
}

// The door rule, independent of Three.js, DOM and plugin host.
export class Door extends EntityObject {
  static state = { open: false, count: 0 };
  static actions = {
    toggle: { reach: Infinity },
    set: { accepts: open => typeof open === 'boolean', reach: Infinity }
  };
  toggle() { this.set(null, !this.state.open); }
  set(_player, open) {
    if (this.state.open === open) return;
    this.state.open = open;
    this.state.count++;
  }
}
