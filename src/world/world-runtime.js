import { WorldObject } from './world-object.js';

// State, commands and events must contain data, not scene objects or callbacks.
// The limits apply to this local proof; wire/snapshot quotas are separate.
function immutableData(value, budget = { left: 10000, chars: 1000000 }, depth = 0) {
  if (--budget.left < 0 || depth > 32) throw new Error('World data exceeds limits');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string' && value.length <= 65536) {
    budget.chars -= value.length;
    if (budget.chars < 0) throw new Error('World data exceeds limits');
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) {
    if (value.length > budget.left) throw new Error('World data exceeds limits');
    return Object.freeze(Array.from(value, item => immutableData(item, budget, depth + 1)));
  }
  if (value && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    const keys = Reflect.ownKeys(value);
    if (keys.length > budget.left) throw new Error('World data exceeds limits');
    return Object.freeze(Object.fromEntries(keys.map(key => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (typeof key !== 'string' || !descriptor?.enumerable || !Object.hasOwn(descriptor, 'value'))
        throw new Error('World data must be JSON-compatible');
      budget.chars -= key.length;
      if (budget.chars < 0) throw new Error('World data exceeds limits');
      return [key, immutableData(descriptor.value, budget, depth + 1)];
    })));
  }
  throw new Error('World data must be JSON-compatible');
}

const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
const refused = code => ({ ok: false, code });

// Owns the authoritative in-process state of registered logical objects.
// No rendering, input, transport, storage or application-level access policy.
export class WorldRuntime {
  #id;
  #records = new Map();
  #listeners = new Set();
  #executing = false;

  constructor(id) {
    if (!validId(id)) throw new Error('Invalid world ID');
    this.#id = id;
  }

  get id() { return this.#id; }

  registerObject({ id, typeId, initialState, validate, commands }) {
    if (this.#executing) throw new Error('Cannot register objects during a command');
    if (!validId(id) || !validId(typeId) || this.#records.has(id)) throw new Error('Invalid or duplicate world object ID');
    if (typeof validate !== 'function') throw new Error('World object state validator is required');
    const state = immutableData(initialState);
    if (validate(state) !== true) throw new Error('Invalid initial object state');
    const handlers = new Map();
    for (const [type, handler] of Object.entries(commands ?? {})) {
      if (!validId(type) || typeof handler?.validate !== 'function' || typeof handler?.apply !== 'function')
        throw new Error('Invalid world command definition');
      handlers.set(type, Object.freeze({ validate: handler.validate, apply: handler.apply }));
    }
    const instance = new WorldObject(id, typeId);
    const current = Object.freeze({ id, typeId, version: 0, state });
    this.#records.set(id, { instance, current, validate, handlers });
    instance.activate();
    return instance;
  }

  object(id) { return this.#records.get(id)?.instance; }
  read(id) { return this.#records.get(id)?.current; }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new Error('World event listener must be a function');
    const entry = { listener };
    this.#listeners.add(entry);
    return () => this.#listeners.delete(entry);
  }

  execute(command) {
    if (this.#executing) return refused('command-in-progress');
    if (!command || typeof command !== 'object') return refused('invalid-command');
    const { worldId, objectId, type, expectedVersion, payload: input } = command;
    if (worldId !== this.id || !validId(objectId) || !validId(type) ||
        !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) return refused('invalid-command');
    const record = this.#records.get(objectId);
    if (!record || !record.instance.active) return refused('unknown-object');
    const previous = record.current;
    if (expectedVersion !== previous.version) return refused('version-conflict');
    const handler = record.handlers.get(type);
    if (!handler) return refused('unknown-command');
    let payload;
    try { payload = immutableData(input); }
    catch { return refused('invalid-payload'); }

    this.#executing = true;
    try {
      let next;
      try {
        if (handler.validate(payload, previous.state) !== true) return refused('invalid-payload');
        const proposed = handler.apply(previous.state, payload);
        if (proposed === previous.state) return { ok: true, changed: false, object: previous };
        next = immutableData(proposed);
        if (record.validate(next) !== true) return refused('invalid-state');
      } catch {
        return refused('command-failed');
      }
      if (previous.version === Number.MAX_SAFE_INTEGER) return refused('version-exhausted');
      const current = Object.freeze({ ...previous, version: previous.version + 1, state: next });
      const event = Object.freeze({ worldId: this.id, type: 'object-state-changed', commandType: type, object: current });
      record.current = current;
      // Commit precedes notification. One failing observer must not prevent
      // other observers from receiving the committed event.
      let notificationErrors = 0;
      for (const entry of [...this.#listeners]) {
        try { entry.listener(event); }
        catch { notificationErrors++; }
      }
      return { ok: true, changed: true, object: current, event, notificationErrors };
    } finally {
      this.#executing = false;
    }
  }
}
