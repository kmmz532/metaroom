// context.entities.save() の内容を、World の id と定義の版を付けて文字列にする。
// 物ごとの中身は、復元するときに entities.load() が確かめる
import { immutableData, validId } from './world-data.js';

export const WORLD_SNAPSHOT_SCHEMA_VERSION = 4;
export const MAX_SNAPSHOT_TEXT_LENGTH = 4_000_000;
const positiveVersion = value => Number.isSafeInteger(value) && value > 0;
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const refused = code => ({ ok: false, code });

export function normalizeWorldSnapshot(input) {
  let snapshot;
  try { snapshot = immutableData(input, { left: 100000, chars: 2000000, maxDepth: 35 }); }
  catch { return refused('invalid-snapshot'); }
  if (!plain(snapshot) || !positiveVersion(snapshot.schemaVersion)) return refused('invalid-snapshot');
  if (snapshot.schemaVersion !== WORLD_SNAPSHOT_SCHEMA_VERSION) return refused('unsupported-snapshot-version');
  const { schemaVersion, worldId, definitionVersion, entities, ...rest } = snapshot;
  if (Object.keys(rest).length || !validId(worldId) || !positiveVersion(definitionVersion) ||
      !plain(entities) || !plain(entities.objects)) return refused('invalid-snapshot');
  // その場にいた参加者は保存しない
  const { tick, random, counts, objects, secrets, moved } = entities;
  if (!Number.isSafeInteger(tick) || !Number.isInteger(random) || !plain(counts) || (secrets !== undefined && !plain(secrets)) ||
    (moved !== undefined && !(Array.isArray(moved) && moved.every((id) => typeof id === 'string')))) return refused('invalid-snapshot');
  return { ok: true, snapshot: { schemaVersion, worldId, definitionVersion, entities: { tick, random, counts, objects, ...(secrets && { secrets }), ...(moved && { moved }) } } };
}

export const createWorldSnapshot = ({ worldId, definitionVersion = 1, entities }) =>
  ({ schemaVersion: WORLD_SNAPSHOT_SCHEMA_VERSION, worldId, definitionVersion, entities: entities.save() });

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
