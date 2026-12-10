// アバターの共有設定（公開・非公開と画質）を、元のアバターの識別子ごとに保存する。key は保存先の名前
export const DEFAULT_SHARE_PREFERENCE_KEY = 'metaroom:avatar-sharing:v1';
const modes = new Set(['private', 'public']);
const qualities = new Set(['original', 'high', 'medium', 'low']);
export function validateSharePreference(value) {
  if (
    !value ||
    !modes.has(value.mode) ||
    !qualities.has(value.quality) ||
    typeof value.source !== 'string' ||
    !/^([a-f0-9]{64}):[01]*:\d+$/.test(value.source) ||
    value.source.length > 12000
  )
    return null;
  return { source: value.source, mode: value.mode, quality: value.quality };
}
export function readSharePreference(storage, key = DEFAULT_SHARE_PREFERENCE_KEY) {
  try {
    return validateSharePreference(JSON.parse(storage.getItem(key) || 'null'));
  } catch {
    return null;
  }
}
export function writeSharePreference(storage, value, key = DEFAULT_SHARE_PREFERENCE_KEY) {
  try {
    const preference = validateSharePreference(value);
    if (preference) storage.setItem(key, JSON.stringify(preference));
    else storage.removeItem(key);
  } catch {}
}
export function matchSharePreference(value, source) {
  const preference = validateSharePreference(value);
  return preference && preference.source === source ? preference : null;
}
