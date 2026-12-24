import { immutableData, validId } from './world-data.js';

const MAX_GROUPS = 4096;
const identity = Object.freeze({
  position: Object.freeze({ x: 0, y: 0, z: 0 }), yaw: 0, scale: 1
});
const fail = code => ({ ok: false, code });
const finite = value => typeof value === 'number' && Number.isFinite(value);

export function normalizeGroupTransform(input = {}) {
  input = immutableData(input);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid group transform');
  const keys = Object.keys(input);
  if (keys.some(key => !['position', 'yaw', 'scale'].includes(key))) throw new Error('Invalid group transform');
  const position = input.position ?? {};
  if (!position || typeof position !== 'object' || Array.isArray(position) ||
      Object.keys(position).some(key => !['x', 'y', 'z'].includes(key))) throw new Error('Invalid group position');
  const result = {
    position: {
      x: position.x ?? 0, y: position.y ?? 0, z: position.z ?? 0
    },
    yaw: input.yaw ?? 0,
    scale: input.scale ?? 1
  };
  if (![result.position.x, result.position.y, result.position.z, result.yaw, result.scale].every(finite) ||
      result.scale <= 0) throw new Error('Group transform values must be finite and scale must be positive');
  return Object.freeze({ position: Object.freeze(result.position), yaw: result.yaw, scale: result.scale });
}

function compose(parent, local) {
  const p = parent.position, l = local.position;
  const c = Math.cos(parent.yaw), s = Math.sin(parent.yaw);
  return normalizeGroupTransform({
    position: {
      x: p.x + (c * l.x + s * l.z) * parent.scale,
      y: p.y + l.y * parent.scale,
      z: p.z + (-s * l.x + c * l.z) * parent.scale
    },
    yaw: parent.yaw + local.yaw,
    scale: parent.scale * local.scale
  });
}
function relative(parent, world) {
  const dx = (world.position.x - parent.position.x) / parent.scale;
  const dy = (world.position.y - parent.position.y) / parent.scale;
  const dz = (world.position.z - parent.position.z) / parent.scale;
  const c = Math.cos(parent.yaw), s = Math.sin(parent.yaw);
  return normalizeGroupTransform({
    position: { x: c * dx - s * dz, y: dy, z: s * dx + c * dz },
    yaw: world.yaw - parent.yaw,
    scale: world.scale / parent.scale
  });
}
const groupRecord = (id, parentId, transform) => Object.freeze({ id, parentId, transform });

export class WorldGroupRegistry {
  #groups = new Map();
  #placements = new Map();

  #groupWorld(id, visiting = new Set()) {
    const group = this.#groups.get(id);
    if (!group) throw new Error('Unknown group');
    if (visiting.has(id)) throw new Error('Group cycle');
    if (visiting.size >= 128) throw new Error('Group hierarchy exceeds depth limit');
    visiting.add(id);
    const parent = group.parentId === null ? identity : this.#groupWorld(group.parentId, visiting);
    visiting.delete(id);
    return compose(parent, group.transform);
  }
  #parentWorld(parentId) {
    return parentId === null ? identity : this.#groupWorld(parentId);
  }
  #wouldCycle(id, parentId) {
    for (let current = parentId; current !== null;) {
      if (current === id) return true;
      current = this.#groups.get(current)?.parentId ?? null;
    }
    return false;
  }

  hasGroup(id) { return this.#groups.has(id); }

  createGroup({ id, parentId = null, transform = {} }) {
    if (!validId(id) || this.#groups.has(id) || this.#placements.has(id) || this.#groups.size >= MAX_GROUPS)
      throw new Error('Invalid, duplicate, or excessive group ID');
    if (parentId !== null && !this.#groups.has(parentId)) throw new Error('Unknown parent group');
    let depth = 0;
    for (let current = parentId; current !== null; current = this.#groups.get(current)?.parentId ?? null)
      if (++depth >= 128) throw new Error('Group hierarchy exceeds depth limit');
    const record = groupRecord(id, parentId, normalizeGroupTransform(transform));
    this.#groups.set(id, record);
    return record;
  }
  group(id) { return this.#groups.get(id); }
  groups() { return [...this.#groups.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }

  groupWorldTransform(id) { return this.#groupWorld(id); }
  objectWorldTransform(objectId) {
    const placement = this.#placements.get(objectId) ?? { parentGroupId: null, transform: identity };
    return compose(this.#parentWorld(placement.parentGroupId), placement.transform);
  }
  objectPlacement(objectId) {
    return this.#placements.get(objectId) ?? Object.freeze({ parentGroupId: null, transform: identity });
  }

  setGroupTransform(id, transform) {
    const current = this.#groups.get(id);
    if (!current) return fail('unknown-group');
    const next = groupRecord(id, current.parentId, normalizeGroupTransform(transform));
    this.#groups.set(id, next);
    return { ok: true, group: next };
  }
  setObjectTransform(objectId, transform) {
    const current = this.objectPlacement(objectId);
    const next = Object.freeze({ parentGroupId: current.parentGroupId, transform: normalizeGroupTransform(transform) });
    this.#placements.set(objectId, next);
    return { ok: true, placement: next };
  }
  reparentGroup(id, parentId, { mode = 'keep-world' } = {}) {
    const current = this.#groups.get(id);
    if (!current) return fail('unknown-group');
    if (parentId !== null && !this.#groups.has(parentId)) return fail('unknown-group');
    if (parentId === id || this.#wouldCycle(id, parentId)) return fail('group-cycle');
    if (mode !== 'keep-world' && mode !== 'keep-local') return fail('invalid-transform-mode');
    let transform = current.transform;
    if (mode === 'keep-world') {
      const world = this.#groupWorld(id);
      transform = relative(this.#parentWorld(parentId), world);
    }
    try {
      const next = groupRecord(id, parentId, transform);
      this.#groups.set(id, next);
      return { ok: true, group: next };
    } catch { return fail('invalid-transform'); }
  }
  reparentObject(objectId, parentGroupId, { mode = 'keep-world' } = {}) {
    if (parentGroupId !== null && !this.#groups.has(parentGroupId)) return fail('unknown-group');
    if (mode !== 'keep-world' && mode !== 'keep-local') return fail('invalid-transform-mode');
    const current = this.objectPlacement(objectId);
    let transform = current.transform;
    if (mode === 'keep-world') {
      const world = this.objectWorldTransform(objectId);
      transform = relative(this.#parentWorld(parentGroupId), world);
    }
    try {
      const next = Object.freeze({ parentGroupId, transform });
      this.#placements.set(objectId, next);
      return { ok: true, placement: next };
    } catch { return fail('invalid-transform'); }
  }
  ungroup(id) {
    const group = this.#groups.get(id);
    if (!group) return fail('unknown-group');
    const children = this.groups().filter(item => item.parentId === id);
    const objects = [...this.#placements].filter(([, placement]) => placement.parentGroupId === id);
    try {
      const parentWorld = this.#parentWorld(group.parentId);
      const nextGroups = children.map(child => groupRecord(
        child.id, group.parentId, relative(parentWorld, this.#groupWorld(child.id))
      ));
      const nextObjects = objects.map(([objectId]) => [objectId, Object.freeze({
        parentGroupId: group.parentId,
        transform: relative(parentWorld, this.objectWorldTransform(objectId))
      })]);
      for (const child of nextGroups) this.#groups.set(child.id, child);
      for (const [objectId, placement] of nextObjects) this.#placements.set(objectId, placement);
      this.#groups.delete(id);
      return { ok: true, groupId: id, movedGroups: children.length, movedObjects: objects.length };
    } catch { return fail('invalid-transform'); }
  }

  prepareCloneGroup(id, { groupIds = {}, objectIds = {} } = {}) {
    const source = this.#groups.get(id);
    if (!source) return fail('unknown-group');
    const descendants = new Set([id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const group of this.#groups.values()) {
        if (group.parentId !== null && descendants.has(group.parentId) && !descendants.has(group.id)) {
          descendants.add(group.id);
          changed = true;
        }
      }
    }
    const memberObjects = [...this.#placements]
      .filter(([, placement]) => placement.parentGroupId !== null && descendants.has(placement.parentGroupId))
      .map(([objectId]) => objectId);
    try {
      groupIds = immutableData(groupIds);
      objectIds = immutableData(objectIds);
    } catch { return fail('invalid-clone-ids'); }
    const plainMap = value => value && typeof value === 'object' && !Array.isArray(value) &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
    if (!plainMap(groupIds) || !plainMap(objectIds)) return fail('invalid-clone-ids');
    const groupEntries = [...descendants].map(oldId => [oldId, groupIds[oldId]]);
    const objectEntries = memberObjects.map(oldId => [oldId, objectIds[oldId]]);
    if (!plainMap(groupIds) || !plainMap(objectIds) ||
        Object.keys(groupIds).length !== groupEntries.length ||
        Object.keys(objectIds).length !== objectEntries.length ||
        groupEntries.some(([oldId, newId]) => !Object.hasOwn(groupIds, oldId) || !validId(newId)) ||
        objectEntries.some(([oldId, newId]) => !Object.hasOwn(objectIds, oldId) || !validId(newId)))
      return fail('invalid-clone-ids');
    const allNewIds = [...groupEntries.map(([, newId]) => newId), ...objectEntries.map(([, newId]) => newId)];
    if (new Set(allNewIds).size !== allNewIds.length ||
        allNewIds.some(newId => this.#groups.has(newId) || this.#placements.has(newId)))
      return fail('duplicate-clone-id');
    const newGroups = [...descendants].map(oldId => {
      const current = this.#groups.get(oldId);
      const parentId = oldId === id ? source.parentId : groupIds[current.parentId];
      return groupRecord(groupIds[oldId], parentId, current.transform);
    });
    const newPlacements = memberObjects.map(oldId => {
      const current = this.#placements.get(oldId);
      return [objectIds[oldId], Object.freeze({
        parentGroupId: groupIds[current.parentGroupId], transform: current.transform
      })];
    });
    return {
      ok: true, sourceGroupId: id, groupIds: Object.freeze({ ...groupIds }),
      objectIds: Object.freeze({ ...objectIds }), groups: newGroups, placements: newPlacements
    };
  }
  commitClone(plan) {
    for (const group of plan.groups) this.#groups.set(group.id, group);
    for (const [objectId, placement] of plan.placements) this.#placements.set(objectId, placement);
  }

  removeObject(objectId) { this.#placements.delete(objectId); }

  snapshot(objectIds) {
    const ids = [...objectIds].sort();
    const placements = ids.map(objectId => {
      const value = this.objectPlacement(objectId);
      return Object.freeze({ objectId, parentGroupId: value.parentGroupId, transform: value.transform });
    });
    return Object.freeze({ groups: Object.freeze(this.groups()), placements: Object.freeze(placements) });
  }
  validateSnapshot(groups, placements, objectIds) {
    if (!Array.isArray(groups) || !Array.isArray(placements)) return fail('invalid-snapshot');
    const knownObjects = new Set(objectIds);
    const groupMap = new Map();
    try {
      if (groups.length > MAX_GROUPS || placements.length !== knownObjects.size) return fail('invalid-snapshot');
      for (const item of groups) {
        if (!item || typeof item !== 'object' || Object.keys(item).sort().join(',') !== 'id,parentId,transform' ||
            !validId(item.id) || knownObjects.has(item.id) || groupMap.has(item.id) ||
            (item.parentId !== null && !validId(item.parentId))) return fail('invalid-snapshot');
        groupMap.set(item.id, groupRecord(item.id, item.parentId, normalizeGroupTransform(item.transform)));
      }
      for (const group of groupMap.values()) {
        if (group.parentId !== null && !groupMap.has(group.parentId)) return fail('invalid-snapshot');
        let current = group.parentId;
        const visited = new Set([group.id]);
        while (current !== null) {
          if (visited.size >= 128 || visited.has(current)) return fail('invalid-snapshot');
          visited.add(current);
          current = groupMap.get(current)?.parentId ?? null;
        }
      }
      const placementMap = new Map();
      for (const item of placements) {
        if (!item || typeof item !== 'object' ||
            Object.keys(item).sort().join(',') !== 'objectId,parentGroupId,transform' ||
            !knownObjects.has(item.objectId) || placementMap.has(item.objectId) ||
            (item.parentGroupId !== null && !groupMap.has(item.parentGroupId))) return fail('invalid-snapshot');
        placementMap.set(item.objectId, Object.freeze({
          parentGroupId: item.parentGroupId, transform: normalizeGroupTransform(item.transform)
        }));
      }
      if (placementMap.size !== knownObjects.size) return fail('invalid-snapshot');
      return { ok: true, groups: groupMap, placements: placementMap };
    } catch { return fail('invalid-snapshot'); }
  }
  restore(validated) {
    this.#groups = new Map(validated.groups);
    this.#placements = new Map(validated.placements);
  }
}
