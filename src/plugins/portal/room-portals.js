// 部屋が宣言したポータルを対にして、移動先を自動で決める。
// declaration: { id, area, to, at: [x, z], rotation, ... }
// 対は「相手の area が自分の to で、相手の to が自分の area」なもの。
export function resolveRoomPortals(declarations) {
  const gates = declarations.map((def) => ({ ...def }));
  for (const gate of gates) {
    const pair = gates.find((other) => other !== gate && other.area === gate.to && other.to === gate.area);
    if (!pair) throw new Error(`portal ${gate.id} has no pair in ${gate.to}`);
    gate.pair = pair.id;
    gate.areas = [gate.area, gate.to];
    gate.exit = {
      x: pair.at[0] + Math.sin(pair.rotation) * 1.2,
      z: pair.at[1] + Math.cos(pair.rotation) * 1.2,
      facing: pair.rotation
    };
  }
  return gates;
}
