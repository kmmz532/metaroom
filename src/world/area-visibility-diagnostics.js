// Portal の接続関係から、現在地の近くにある Area 候補を計測する。
// 開口部の可視性は判定せず、描画状態も変更しない。デバッグ用の診断に限定する。

const defaultNow = () => (globalThis.performance?.now?.() ?? Date.now());

export function measurePortalAreaCandidates({
  areas = [],
  portals = [],
  currentId = null,
  nextId = null,
  maxDepth = 2,
  maxAreas = 64,
  now = defaultNow
} = {}) {
  const startedAt = now();
  const areaEntries = Array.isArray(areas) ? areas : [...areas];
  const known = new Map(areaEntries);
  const adjacency = new Map(areaEntries.map(([id]) => [id, new Set()]));

  for (const portal of portals) {
    const connected = portal?.areas;
    if (!Array.isArray(connected) || connected.length !== 2) continue;
    const [a, b] = connected;
    if (!adjacency.has(a) || !adjacency.has(b) || a === b) continue;
    adjacency.get(a).add(b);
    adjacency.get(b).add(a);
  }

  const depthLimit = Number.isFinite(maxDepth) ? Math.max(0, Math.floor(maxDepth)) : 2;
  const areaLimit = Number.isFinite(maxAreas) ? Math.max(1, Math.floor(maxAreas)) : 64;
  const queue = [];
  const candidateIds = new Set();
  for (const [id, depth] of [[currentId, 0], [nextId, currentId === null ? 0 : 1]]) {
    if (known.has(id) && !candidateIds.has(id)) {
      candidateIds.add(id);
      queue.push({ id, depth });
    }
  }

  let truncated = false;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const { id, depth } = queue[cursor];
    if (depth >= depthLimit) continue;
    for (const neighbor of adjacency.get(id) ?? []) {
      if (candidateIds.has(neighbor)) continue;
      if (candidateIds.size >= areaLimit) {
        truncated = true;
        break;
      }
      candidateIds.add(neighbor);
      queue.push({ id: neighbor, depth: depth + 1 });
    }
    if (truncated) break;
  }

  const visibleIds = new Set(
    areaEntries.filter(([, area]) => area?.group?.visible === true).map(([id]) => id)
  );
  const candidateNotVisibleIds = [...candidateIds].filter((id) => !visibleIds.has(id));
  const visibleOutsideCandidatesIds = [...visibleIds].filter((id) => !candidateIds.has(id));

  return {
    currentId,
    nextId,
    maxDepth: depthLimit,
    maxAreas: areaLimit,
    portalCount: portals.length,
    candidateIds: [...candidateIds],
    visibleIds: [...visibleIds],
    candidateCount: candidateIds.size,
    visibleCount: visibleIds.size,
    candidateNotVisibleIds,
    candidateNotVisibleCount: candidateNotVisibleIds.length,
    visibleOutsideCandidatesIds,
    visibleOutsideCandidatesCount: visibleOutsideCandidatesIds.length,
    truncated,
    searchMs: Math.max(0, now() - startedAt)
  };
}
