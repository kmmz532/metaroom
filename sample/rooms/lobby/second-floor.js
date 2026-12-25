// ロビー2階の寸法。段高は歩いて上れる上限（12cm）以下に収める。
export const LOBBY_FLOOR_Y = 2.8;
export const LOBBY_CEILING = 5.6;
export const STAIR = {
  steps: 24,
  tread: 0.28,
  width: 0.96,
  centerX: 3.42,
  southEdge: 3.36
};
export const stepHeight = LOBBY_FLOOR_Y / STAIR.steps;

export function stairSteps() {
  return Array.from({ length: STAIR.steps }, (_, i) => ({
    index: i,
    topY: (i + 1) * stepHeight,
    centerX: STAIR.centerX,
    centerZ: STAIR.southEdge - STAIR.tread / 2 - i * STAIR.tread,
    width: STAIR.width,
    depth: STAIR.tread
  }));
}

// 2階の床。階段レーン（x >= 2.94）の上には床を張らない（上る途中で床の判定に当たるため）。
// 踊り場だけ最上段の北側に張る。
export const MEZZANINE = { minX: -4, maxX: 2.94, minZ: -4, maxZ: -2.4, topY: LOBBY_FLOOR_Y };
export const LANDING = { minX: 2.94, maxX: 3.9, minZ: -4, maxZ: -3.36, topY: LOBBY_FLOOR_Y };
// 階段吹き抜け西縁の手すり。メザニン南縁の角から階段手すりの上端までを繋ぐ区間。
// 踊り場からメザニンへの通行口（z < LANDING.maxZ）は含まない。
export const STAIRWELL_RAIL = { x: MEZZANINE.maxX, minZ: LANDING.maxZ, maxZ: MEZZANINE.maxZ };

// 階段本体のコライダーは stairs プラグイン（createStairs）が返す。ここは床と手すりだけ。
export function secondFloorColliders() {
  const colliders = [];
  for (const [id, f] of [['lobby-mezzanine', MEZZANINE], ['lobby-landing', LANDING]]) {
    colliders.push({ id, ...f, minY: f.topY - 0.18 });
  }
  // 2階南縁の手すり（下を通れるよう minY 付き）
  colliders.push({
    id: 'lobby-mezzanine-rail',
    minX: MEZZANINE.minX, maxX: MEZZANINE.maxX,
    minZ: MEZZANINE.maxZ - 0.05, maxZ: MEZZANINE.maxZ + 0.05,
    minY: LOBBY_FLOOR_Y, topY: LOBBY_FLOOR_Y + 0.95
  });
  // 吹き抜け西縁の手すり（階段を上る側は階段手すりの判定と重なる範囲だけ）
  colliders.push({
    id: 'lobby-stairwell-rail',
    minX: STAIRWELL_RAIL.x - 0.04, maxX: STAIRWELL_RAIL.x + 0.04,
    minZ: STAIRWELL_RAIL.minZ, maxZ: STAIRWELL_RAIL.maxZ,
    minY: LOBBY_FLOOR_Y, topY: LOBBY_FLOOR_Y + 0.95
  });
  return colliders;
}
