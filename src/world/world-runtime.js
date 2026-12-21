import { WorldObject } from './world-object.js';
import { immutableData, validId } from './world-data.js';
import { normalizeWorldSnapshot, WORLD_SNAPSHOT_SCHEMA_VERSION } from './world-snapshot.js';

const refused = code => ({ ok: false, code });
const WORLD_ACTION_FIELDS = Object.freeze(['worldId', 'objectId', 'actionType', 'expectedVersion', 'payload']);

// Owns the authoritative in-process state of registered logical objects.
// No rendering, input, transport, storage or application-level access policy.
export class WorldRuntime {
  #id;
  #definitionVersion;
  #restoreClosed = false;
  #records = new Map();
  #listeners = new Set();
  #executing = false;

  constructor(id, { definitionVersion = 1 } = {}) {
    if (!validId(id)) throw new Error('Invalid world ID');
    if (!Number.isSafeInteger(definitionVersion) || definitionVersion < 1) throw new Error('Invalid world definition version');
    this.#id = id;
    this.#definitionVersion = definitionVersion;
  }

  get id() { return this.#id; }
  get definitionVersion() { return this.#definitionVersion; }

  registerObject({ id, typeId, initialState, validate, actions }) {
    if (this.#executing) throw new Error('Cannot register objects during a world operation');
    if (!validId(id) || !validId(typeId) || this.#records.has(id)) throw new Error('Invalid or duplicate world object ID');
    if (typeof validate !== 'function') throw new Error('World object state validator is required');
    const state = immutableData(initialState);
    this.#executing = true;
    try {
      if (validate(state) !== true) throw new Error('Invalid initial object state');
    } finally { this.#executing = false; }
    const handlers = new Map();
    for (const [actionType, handler] of Object.entries(actions ?? {})) {
      if (!validId(actionType) || typeof handler?.validate !== 'function' || typeof handler?.apply !== 'function')
        throw new Error('Invalid WorldAction definition');
      handlers.set(actionType, Object.freeze({ validate: handler.validate, apply: handler.apply }));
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
    if (this.#executing) throw new Error('Cannot subscribe during a world operation');
    this.#restoreClosed = true;
    const entry = { listener };
    this.#listeners.add(entry);
    return () => this.#listeners.delete(entry);
  }

  createSnapshot() {
    const objects = [...this.#records.values()].filter(record => record.instance.active)
      .map(record => record.current).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    return Object.freeze({
      schemaVersion: WORLD_SNAPSHOT_SCHEMA_VERSION, worldId: this.id,
      definitionVersion: this.definitionVersion, objects: Object.freeze(objects)
    });
  }

  // Restore only during initialization, before the first action or subscription.
  // Validate every record before committing any of them.
  restoreSnapshot(input) {
    if (this.#executing || this.#restoreClosed) return refused('restore-not-available');
    this.#executing = true;
    try {
      const result = normalizeWorldSnapshot(input);
      if (!result.ok) return result;
      const { snapshot } = result;
      if (snapshot.worldId !== this.id) return refused('world-mismatch');
      if (snapshot.definitionVersion !== this.definitionVersion) return refused('definition-version-mismatch');
      if (snapshot.objects.length !== this.#records.size) return refused('object-set-mismatch');
      const changes = [];
      for (const object of snapshot.objects) {
        const record = this.#records.get(object.id);
        if (!record?.instance.active || record.current.typeId !== object.typeId) return refused('object-set-mismatch');
        try {
          const state = immutableData(object.state);
          if (record.validate(state) !== true) return refused('invalid-state');
          changes.push([record, Object.freeze({ ...object, state })]);
        } catch { return refused('invalid-state'); }
      }
      for (const [record, current] of changes) record.current = current;
      this.#restoreClosed = true;
      return { ok: true };
    } finally { this.#executing = false; }
  }

  applyAction(worldAction) {
    if (this.#executing) return refused('world-action-in-progress');
    this.#restoreClosed = true;
    this.#executing = true;
    try {
      if (!worldAction || typeof worldAction !== 'object') return refused('invalid-world-action');
      let fields;
      try {
        const prototype = Object.getPrototypeOf(worldAction);
        if (prototype !== Object.prototype && prototype !== null) return refused('invalid-world-action');
        if (Reflect.ownKeys(worldAction).length !== WORLD_ACTION_FIELDS.length) return refused('invalid-world-action');
        fields = WORLD_ACTION_FIELDS.map(key => {
          const descriptor = Object.getOwnPropertyDescriptor(worldAction, key);
          if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) throw new Error('Invalid WorldAction field');
          return descriptor.value;
        });
      } catch { return refused('invalid-world-action'); }
      const [worldId, objectId, actionType, expectedVersion, input] = fields;
      if (worldId !== this.id || !validId(objectId) || !validId(actionType) ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) return refused('invalid-world-action');
      const record = this.#records.get(objectId);
      if (!record || !record.instance.active) return refused('unknown-object');
      const previous = record.current;
      if (expectedVersion !== previous.version) return refused('version-conflict');
      const handler = record.handlers.get(actionType);
      if (!handler) return refused('unknown-world-action');
      let payload;
      try { payload = immutableData(input); }
      catch { return refused('invalid-payload'); }
      let next;
      try {
        if (handler.validate(payload, previous.state) !== true) return refused('invalid-payload');
        const proposed = handler.apply(previous.state, payload);
        if (proposed === previous.state) return { ok: true, changed: false, object: previous };
        next = immutableData(proposed);
        if (record.validate(next) !== true) return refused('invalid-state');
      } catch {
        return refused('world-action-failed');
      }
      if (previous.version === Number.MAX_SAFE_INTEGER) return refused('version-exhausted');
      const current = Object.freeze({ ...previous, version: previous.version + 1, state: next });
      const event = Object.freeze({ worldId: this.id, eventType: 'object-state-changed', actionType, object: current });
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
