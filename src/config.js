// プラグインの設定。プラグインの既定値（config.json）に、利用する側の上書き（config/<id>.json）を重ねる。
// 配列はそのまま置き換え、オブジェクトは中身ごとに重ねる
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function mergeConfig(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) return override === undefined ? base : override;
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) out[key] = mergeConfig(base[key], value);
  return out;
}

// url の JSON を読む。ファイルがなければ fallback を返す
export async function fetchJson(url, fallback = {}) {
  const res = await fetch(url);
  if (res.status === 404) return fallback;
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

// プラグインの設定を返す。defaults はプラグインの config.json の内容、
// configBase は上書き用の config/ フォルダーの URL
export async function loadPluginConfig(id, defaults, { configBase, fetcher = fetchJson } = {}) {
  if (!configBase) return mergeConfig({}, defaults);
  const override = await fetcher(new URL(`${id}.json`, configBase).href, {});
  return mergeConfig(defaults, override);
}
