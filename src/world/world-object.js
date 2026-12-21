// Runtime identity of a single placed object. Not a persisted or network ID.
// The symbol travels with copied runtime records, but not with JSON data.
const OBJECT = Symbol('worldObject');

export class WorldObject {
  #phase = 'placing';

  constructor(id, typeId) {
    this.id = id;
    this.typeId = typeId;
    Object.freeze(this);
  }

  get active() { return this.#phase === 'active'; }
  get disposed() { return this.#phase === 'disposed'; }

  activate() {
    if (this.#phase !== 'placing') throw new Error(`Cannot activate object ${this.id} in phase ${this.#phase}`);
    this.#phase = 'active';
  }

  dispose() {
    if (this.disposed) return false;
    this.#phase = 'disposed';
    return true;
  }

  // Connect a runtime resource (e.g. a collider, seat, or presentation root)
  // to its instance without making the instance own renderer resources.
  bind(resource) {
    if (this.disposed) throw new Error(`Object ${this.id} is disposed`);
    const current = WorldObject.of(resource);
    if (current === this) return resource;
    if (current) throw new Error('Resource already belongs to a different world object');
    Object.defineProperty(resource, OBJECT, { value: this, enumerable: true });
    return resource;
  }

  static of(resource) {
    return resource?.[OBJECT];
  }
}
