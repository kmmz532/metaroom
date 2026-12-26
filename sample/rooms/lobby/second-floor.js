// ロビー2階とL字階段の寸法。段高は歩いて上れる上限（12cm）以下に収める。
//
// 階段は南東で曲がるL字。下6段を東へ上り、踊り場で北へ曲がって上20段。
// 上端の先には深さ1.16mの上踊り場があり、西へ曲がってメザニンへ入る。
// メザニンの南東角は45°に面取りし、手すりが勾配→斜め→水平と
// 詰まらずにつながるようにしてある。
export const LOBBY_FLOOR_Y = 2.8;
export const LOBBY_CEILING = 5.6;
export const STAIR = {
  steps: 26,
  lowerSteps: 6,
  upperSteps: 20,
  tread: 0.26,
  width: 1.2,
  // 下段の手前端（入口）のxと、下段レーンの中心z
  entryX: 1.14,
  laneCenterZ: 2.96,
  // 上段レーンの西縁（内側手すりの経路）と東縁
  innerX: 2.7,
  outerX: 3.9,
  // 下段レーンの北縁・南縁
  northEdgeZ: 2.36,
  southEdgeZ: 3.56,
  // 上段の最上段の北端
  topEdgeZ: -2.84
};
export const stepHeight = LOBBY_FLOOR_Y / STAIR.steps;
export const LANDING_Y = STAIR.lowerSteps * stepHeight;

// 踊り場（下段と上段の間）
export const TURN_LANDING = {
  minX: STAIR.innerX, maxX: STAIR.outerX,
  minZ: STAIR.northEdgeZ, maxZ: STAIR.southEdgeZ,
  topY: LANDING_Y
};

// メザニン。南東角だけ45°面取り（南縁はx=2.3まで、斜めに(2.7,-2.8)へ）。
export const MEZZANINE = {
  minX: -4, maxX: 2.7, minZ: -4, maxZ: -2.4,
  chamfer: { southEdgeEndX: 2.3, eastEdgeEndZ: -2.8 },
  topY: LOBBY_FLOOR_Y
};
export const MEZZANINE_POLYGON = [
  [MEZZANINE.minX, MEZZANINE.minZ],
  [MEZZANINE.maxX, MEZZANINE.minZ],
  [MEZZANINE.maxX, MEZZANINE.chamfer.eastEdgeEndZ],
  [MEZZANINE.chamfer.southEdgeEndX, MEZZANINE.maxZ],
  [MEZZANINE.minX, MEZZANINE.maxZ]
];

// 上踊り場。最上段の北側、深さ1.16m。西縁からメザニンへ入る。
export const TOP_LANDING = {
  minX: STAIR.innerX, maxX: STAIR.outerX,
  minZ: -4, maxZ: STAIR.topEdgeZ,
  topY: LOBBY_FLOOR_Y
};

// メザニン側の手すり経路（歩行面の高さで指定、上桟は+0.95m）。
// 階段の内側手すりは上端 (2.7, -2.84) で水平になり、面取りの角の
// 親柱 (2.7, -2.8) が受けて、斜め区間→南縁を西へと一続きになる。
// 踊り場からメザニンへの通行口（x=2.7、z<-2.84）は塞がない。
export const MEZZANINE_RAIL_PATH = [
  { x: MEZZANINE.maxX, y: LOBBY_FLOOR_Y, z: MEZZANINE.chamfer.eastEdgeEndZ, post: true },
  { x: MEZZANINE.chamfer.southEdgeEndX, y: LOBBY_FLOOR_Y, z: MEZZANINE.maxZ, post: true },
  { x: MEZZANINE.minX, y: LOBBY_FLOOR_Y, z: MEZZANINE.maxZ, post: false }
];

export function stairSteps() {
  const steps = [];
  for (let i = 0; i < STAIR.lowerSteps; i++) {
    steps.push({
      flight: 'lower', index: i,
      topY: (i + 1) * stepHeight,
      centerX: STAIR.entryX + STAIR.tread / 2 + i * STAIR.tread,
      centerZ: STAIR.laneCenterZ,
      width: STAIR.width, depth: STAIR.tread
    });
  }
  for (let j = 0; j < STAIR.upperSteps; j++) {
    steps.push({
      flight: 'upper', index: j,
      topY: LANDING_Y + (j + 1) * stepHeight,
      centerX: (STAIR.innerX + STAIR.outerX) / 2,
      centerZ: STAIR.northEdgeZ - STAIR.tread / 2 - j * STAIR.tread,
      width: STAIR.width, depth: STAIR.tread
    });
  }
  return steps;
}

// 2階の床のコライダー。階段・踊り場・手すりのコライダーは
// stairs プラグイン（createLStairs / createRailing）が返す。
// メザニンは面取り形状そのままの凸ポリゴンで表す。
export function secondFloorColliders() {
  return [
    {
      id: 'lobby-mezzanine',
      polygon: MEZZANINE_POLYGON.map((p) => [...p]),
      minX: MEZZANINE.minX, maxX: MEZZANINE.maxX,
      minZ: MEZZANINE.minZ, maxZ: MEZZANINE.maxZ,
      minY: MEZZANINE.topY - 0.18, topY: MEZZANINE.topY
    },
    {
      id: 'lobby-top-landing',
      minX: TOP_LANDING.minX, maxX: TOP_LANDING.maxX,
      minZ: TOP_LANDING.minZ, maxZ: TOP_LANDING.maxZ,
      minY: TOP_LANDING.topY - 0.18, topY: TOP_LANDING.topY
    }
  ];
}
