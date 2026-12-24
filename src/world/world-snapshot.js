import { immutableData, validId } from './world-data.js';
import { WorldGroupRegistry } from './world-groups.js';

export const WORLD_SNAPSHOT_SCHEMA_VERSION = 2;
export const MAX_SNAPSHOT_TEXT_LENGTH = 4_000_000;
const MAX_OBJECTS = 4096;
const positiveVersion = value => Number.isSafeInteger(value) && value > 0;
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const refused = code => ({ ok: false, code });

// Only portable logical data belongs in the snapshot, not rules or presentation.
export function normalizeWorldSnapshot(input) {
  let snapshot;
  try { snapshot = immutableData(input, { left: 100000, chars: 2000000, maxDepth: 35 }); }
  catch { return refused('invalid-snapshot'); }
  if (!snapshot || typeof snapshot !== 'object') return refused('invalid-snapshot');
  if (!positiveVersion(snapshot.schemaVersion)) return refused('invalid-snapshot');
  if (snapshot.schemaVersion > WORLD_SNAPSHOT_SCHEMA_VERSION) return refused('unsupported-snapshot-version');
  const legacy = snapshot.schemaVersion === 1;
  if (!exactKeys(snapshot, legacy
    ? ['schemaVersion', 'worldId', 'definitionVersion', 'objects']
    : ['schemaVersion', 'worldId', 'definitionVersion', 'objects', 'groups', 'placements']) ||
      !validId(snapshot.worldId) || !positiveVersion(snapshot.definitionVersion) ||
      !Array.isArray(snapshot.objects) || snapshot.objects.length > MAX_OBJECTS) return refused('invalid-snapshot');
  const ids = new Set();
  for (const object of snapshot.objects) {
    if (!exactKeys(object, ['id', 'typeId', 'version', 'state']) || !validId(object.id) ||
        !validId(object.typeId) || !Number.isSafeInteger(object.version) || object.version < 0 ||
        ids.has(object.id)) return refused('invalid-snapshot');
    ids.add(object.id);
  }
  if (legacy) {
    const identity = { position: { x: 0, y: 0, z: 0 }, yaw: 0, scale: 1 };
    snapshot = {
      ...snapshot, schemaVersion: WORLD_SNAPSHOT_SCHEMA_VERSION, groups: [],
      placements: snapshot.objects.map(object => ({
        objectId: object.id, parentGroupId: null, transform: identity
      }))
    };
  }
  const hierarchy = new WorldGroupRegistry().validateSnapshot(
    snapshot.groups, snapshot.placements, [...ids]
  );
  if (!hierarchy.ok) return hierarchy;
  snapshot = {
    ...snapshot,
    groups: [...hierarchy.groups.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    placements: [...hierarchy.placements].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([objectId, placement]) => ({ objectId, ...placement }))
  };
  return { ok: true, snapshot };
}

export function encodeWorldSnapshot(input) {
  const result = normalizeWorldSnapshot(input);
  if (!result.ok) return result;
  const text = JSON.stringify(result.snapshot);
  if (text.length > MAX_SNAPSHOT_TEXT_LENGTH) return refused('snapshot-too-large');
  return { ok: true, text, snapshot: result.snapshot };
}

export function decodeWorldSnapshot(text) {
  if (typeof text !== 'string') return refused('invalid-snapshot');
  if (text.length > MAX_SNAPSHOT_TEXT_LENGTH) return refused('snapshot-too-large');
  try { return normalizeWorldSnapshot(JSON.parse(text)); }
  catch { return refused('invalid-snapshot'); }
}
