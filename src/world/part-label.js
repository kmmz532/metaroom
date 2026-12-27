// 検査の報告に使う、物の呼び名。例: 券売機/Box#d8d8d0
// 名前のある物（置いた物のIDを含む）の中の部品は、その名前を前に付ける
export function partLabel({ name, geometry, material, parent, madeAt }) {
  const own = name || `${geometry.type.replace('Geometry', '')}#${[material].flat()[0]?.color?.getHexString?.() ?? ''}`;
  let owner = parent;
  while (owner && !owner.name) owner = owner.parent;
  return `${owner ? `${owner.name}/` : ''}${own}${madeAt ? ` (${madeAt})` : ''}`;
}
