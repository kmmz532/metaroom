import { WorldObject } from './world-object.js';
import { immutableData, validId } from './world-data.js';
import { normalizeWorldSnapshot, WORLD_SNAPSHOT_SCHEMA_VERSION } from './world-snapshot.js';
import { WorldGroupRegistry } from './world-groups.js';

const refused = code => ({ ok: false, code });
const WORLD_ACTION_FIELDS = Object.freeze(['worldId', 'objectId', 'actionType', 'expectedVersion', 'payload']);

function normalizeHandlers(actions) {
  const handlers = new Map();
  for (const [actionType, handler] of Object.entries(actions ?? {})) {
    if (!validId(actionType) || typeof handler?.validate !== 'function' || typeof handler?.apply !== 'function')
      throw new Error('Invalid WorldAction definition');
    handlers.set(actionType, Object.freeze({ validate: handler.validate, apply: handler.apply }));
  }
  return handlers;
}

// Owns the authoritative in-process state of registered logical objects.
// No rendering, input, transport, storage or application-level access policy.
export class WorldRuntime {
  #id;
  #definitionVersion;
  #restoreClosed = false;
  #records = new Map();
  #types = new Map();
  #groups = new WorldGroupRegistry();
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

  #validateInitialState(validate, initialState) {
    const state = immutableData(initialState);
    this.#executing = true;
    try {
      if (validate(state) !== true) throw new Error('Invalid initial object state');
    } finally { this.#executing = false; }
    return state;
  }

  #notify(event) {
    const wasExecuting = this.#executing;
    this.#executing = true;
    let notificationErrors = 0;
    try {
      for (const entry of [...this.#listeners]) {
        try { entry.listener(event); }
        catch { notificationErrors++; }
      }
    } finally { this.#executing = wasExecuting; }
    return notificationErrors;
  }

  #record(id, typeId, state, validate, handlers, dynamic = false, cloneState = null) {
    const instance = new WorldObject(id, typeId);
    const current = Object.freeze({ id, typeId, version: 0, state });
    instance.activate();
    return { instance, current, validate, handlers, dynamic, cloneState };
  }

  registerObjectType({ typeId, validate, actions, cloneState = null }) {
    if (this.#executing) throw new Error('Cannot register object types during a world operation');
    if (!validId(typeId) || this.#types.has(typeId) || typeof validate !== 'function' ||
        (cloneState !== null && typeof cloneState !== 'function'))
      throw new Error('Invalid or duplicate world object type');
    this.#types.set(typeId, Object.freeze({ validate, handlers: normalizeHandlers(actions), cloneState }));
    return this;
  }

  // Register a known object instance. Existing callers can keep defining rules
  // per instance; reusable types are opt-in through registerObjectType().
  registerObject({ id, typeId, initialState, validate, actions, cloneState = null }) {
    if (this.#executing) throw new Error('Cannot register objects during a world operation');
    if (!validId(id) || !validId(typeId) || this.#records.has(id) || this.#groups.hasGroup(id))
      throw new Error('Invalid or duplicate world object ID');
    if (typeof validate !== 'function' || (cloneState !== null && typeof cloneState !== 'function'))
      throw new Error('World object state validator and cloneState must be functions');
    const state = this.#validateInitialState(validate, initialState);
    const record = this.#record(id, typeId, state, validate, normalizeHandlers(actions), false, cloneState);
    this.#records.set(id, record);
    this.#groups.setObjectTransform(id, {});
    return record.instance;
  }

  // Create another instance from a reusable, data-only object type definition.
  createObject({ id, typeId, initialState }) {
    if (this.#executing) throw new Error('Cannot create objects during a world operation');
    if (!validId(id) || this.#records.has(id) || this.#groups.hasGroup(id))
      throw new Error('Invalid or duplicate world object ID');
    const definition = this.#types.get(typeId);
    if (!definition) throw new Error('Unknown world object type');
    const state = this.#validateInitialState(definition.validate, initialState);
    const record = this.#record(id, typeId, state, definition.validate, definition.handlers, true, definition.cloneState);
    this.#records.set(id, record);
    this.#groups.setObjectTransform(id, {});
    this.#notify(Object.freeze({ worldId: this.id, eventType: 'object-created', object: record.current }));
    return record.instance;
  }

  removeObject(id) {
    if (this.#executing) return refused('world-action-in-progress');
    const record = this.#records.get(id);
    if (!record) return refused('unknown-object');
    this.#restoreClosed = true;
    record.instance.dispose();
    this.#records.delete(id);
    this.#groups.removeObject(id);
    const event = Object.freeze({
      worldId: this.id, eventType: 'object-removed',
      object: Object.freeze({ id: record.current.id, typeId: record.current.typeId, version: record.current.version })
    });
    const notificationErrors = this.#notify(event);
    return { ok: true, event, notificationErrors };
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
    const hierarchy = this.#groups.snapshot(objects.map(object => object.id));
    return Object.freeze({
      schemaVersion: WORLD_SNAPSHOT_SCHEMA_VERSION, worldId: this.id,
      definitionVersion: this.definitionVersion, objects: Object.freeze(objects),
      groups: hierarchy.groups, placements: hierarchy.placements
    });
  }

  // Restore during initialization only. Known reusable types can reconstruct
  // missing instances; all records are validated before any mutation is committed.
  restoreSnapshot(input) {
    if (this.#executing || this.#restoreClosed) return refused('restore-not-available');
    this.#executing = true;
    try {
      const result = normalizeWorldSnapshot(input);
      if (!result.ok) return result;
      const { snapshot } = result;
      if (snapshot.worldId !== this.id) return refused('world-mismatch');
      if (snapshot.definitionVersion !== this.definitionVersion) return refused('definition-version-mismatch');
      const hierarchy = this.#groups.validateSnapshot(
        snapshot.groups, snapshot.placements, snapshot.objects.map(object => object.id)
      );
      if (!hierarchy.ok) return hierarchy;
      const changes = [];
      const retainedIds = new Set();
      for (const object of snapshot.objects) {
        const existing = this.#records.get(object.id);
        const definition = this.#types.get(object.typeId);
        if (existing && existing.current.typeId !== object.typeId) return refused('object-set-mismatch');
        if (!existing && !definition) return refused('object-set-mismatch');
        const validate = existing?.validate ?? definition.validate;
        const handlers = existing?.handlers ?? definition.handlers;
        const cloneState = existing ? existing.cloneState : definition.cloneState;
        try {
          const state = immutableData(object.state);
          if (validate(state) !== true) return refused('invalid-state');
          const current = Object.freeze({ ...object, state });
          changes.push({ id: object.id, existing, current, validate, handlers, cloneState });
          retainedIds.add(object.id);
        } catch { return refused('invalid-state'); }
      }

      // Individually registered objects belong to the fixed world definition.
      // Only instances created from reusable types may be absent from a snapshot.
      for (const [id, record] of this.#records) {
        if (!retainedIds.has(id) && !record.dynamic) return refused('object-set-mismatch');
      }

      // Commit only after the complete snapshot and every type-specific state pass.
      for (const [id, record] of this.#records) {
        if (!retainedIds.has(id)) {
          record.instance.dispose();
          this.#records.delete(id);
        }
      }
      for (const change of changes) {
        if (change.existing) change.existing.current = change.current;
        else this.#records.set(change.id, this.#record(
          change.id, change.current.typeId, change.current.state, change.validate, change.handlers, true, change.cloneState
        ));
      }
      this.#groups.restore(hierarchy);
      this.#restoreClosed = true;
      return { ok: true };
    } finally { this.#executing = false; }
  }

  createGroup(options) {
    if (this.#executing) return refused('world-action-in-progress');
    this.#restoreClosed = true;
    try {
      const group = this.#groups.createGroup(options);
      const notificationErrors = this.#notify(Object.freeze({ worldId: this.id, eventType: 'group-created', group }));
      return { ok: true, group, notificationErrors };
    } catch { return refused('invalid-group'); }
  }

  group(id) { return this.#groups.group(id); }
  groups() { return this.#groups.groups(); }
  groupWorldTransform(id) { return this.#groups.groupWorldTransform(id); }
  objectWorldTransform(id) {
    if (!this.#records.has(id)) return undefined;
    return this.#groups.objectWorldTransform(id);
  }

  setGroupTransform(id, transform) {
    if (this.#executing) return refused('world-action-in-progress');
    this.#restoreClosed = true;
    try {
      const result = this.#groups.setGroupTransform(id, transform);
      if (!result.ok) return result;
      const notificationErrors = this.#notify(Object.freeze({ worldId: this.id, eventType: 'group-transformed', group: result.group }));
      return { ...result, notificationErrors };
    } catch { return refused('invalid-transform'); }
  }

  setObjectTransform(id, transform) {
    if (this.#executing) return refused('world-action-in-progress');
    if (!this.#records.has(id)) return refused('unknown-object');
    this.#restoreClosed = true;
    try {
      const result = this.#groups.setObjectTransform(id, transform);
      const notificationErrors = this.#notify(Object.freeze({
        worldId: this.id, eventType: 'object-transformed',
        objectId: id, transform: result.placement.transform
      }));
      return { ...result, notificationErrors };
    } catch { return refused('invalid-transform'); }
  }

  reparentGroup(id, parentId, options) {
    if (this.#executing) return refused('world-action-in-progress');
    this.#restoreClosed = true;
    try {
      const result = this.#groups.reparentGroup(id, parentId, options);
      if (!result.ok) return result;
      const notificationErrors = this.#notify(Object.freeze({ worldId: this.id, eventType: 'group-reparented', group: result.group }));
      return { ...result, notificationErrors };
    } catch { return refused('invalid-transform'); }
  }

  reparentObject(id, parentGroupId, options) {
    if (this.#executing) return refused('world-action-in-progress');
    if (!this.#records.has(id)) return refused('unknown-object');
    this.#restoreClosed = true;
    try {
      const result = this.#groups.reparentObject(id, parentGroupId, options);
      if (!result.ok) return result;
      const notificationErrors = this.#notify(Object.freeze({
        worldId: this.id, eventType: 'object-reparented', objectId: id, placement: result.placement
      }));
      return { ...result, notificationErrors };
    } catch { return refused('invalid-transform'); }
  }


  cloneGroup(id, { groupIds = {}, objectIds = {} } = {}) {
    if (this.#executing) return refused('world-action-in-progress');
    this.#restoreClosed = true;
    this.#executing = true;
    try {
      const plan = this.#groups.prepareCloneGroup(id, { groupIds, objectIds });
      if (!plan.ok) return plan;
      const records = [];
      for (const [sourceId, newId] of Object.entries(plan.objectIds)) {
        const source = this.#records.get(sourceId);
        if (!source || !source.dynamic) return refused('object-not-cloneable');
        let state;
        try {
          state = immutableData(source.cloneState
            ? source.cloneState(source.current.state, { groupIds: plan.groupIds, objectIds: plan.objectIds })
            : source.current.state);
          if (source.validate(state) !== true) return refused('invalid-clone-state');
        } catch { return refused('invalid-clone-state'); }
        records.push([newId, this.#record(
          newId, source.current.typeId, state, source.validate, source.handlers, true, source.cloneState
        )]);
      }
      this.#groups.commitClone(plan);
      for (const [objectId, record] of records) this.#records.set(objectId, record);
      const event = Object.freeze({
        worldId: this.id, eventType: 'group-cloned', sourceGroupId: id,
        groupIds: plan.groupIds, objectIds: plan.objectIds
      });
      const notificationErrors = this.#notify(event);
      return { ok: true, groupId: plan.groupIds[id], groupIds: plan.groupIds, objectIds: plan.objectIds, event, notificationErrors };
    } finally { this.#executing = false; }
  }

  ungroup(id) {
    if (this.#executing) return refused('world-action-in-progress');
    this.#restoreClosed = true;
    try {
      const result = this.#groups.ungroup(id);
      if (!result.ok) return result;
      const notificationErrors = this.#notify(Object.freeze({ worldId: this.id, eventType: 'group-ungrouped', ...result }));
      return { ...result, notificationErrors };
    } catch { return refused('invalid-transform'); }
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
      const notificationErrors = this.#notify(event);
      return { ok: true, changed: true, object: current, event, notificationErrors };
    } finally {
      this.#executing = false;
    }
  }
}
