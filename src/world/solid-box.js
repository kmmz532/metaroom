const TOLERANCE = 0.05; // 角の丸みとして許す、面からのずれ（m）
const known = new WeakMap(); // geometry → { version, solid }

// 囲む範囲（boundingBox）が、そのまま中の詰まった箱とみなせる形か。
// 頂点を動かして曲げた BoxGeometry は、囲む範囲の中に空いた所があるため除く
export function isSolidBox(geometry) {
  if (geometry?.type !== 'BoxGeometry') return false;
  const { position, normal } = geometry.attributes;
  const cached = known.get(geometry);
  if (cached?.version === position.version) return cached.solid;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  let solid = true;
  for (let i = 0; normal && solid && i < position.count; i++) {
    const n = [normal.getX(i), normal.getY(i), normal.getZ(i)];
    const axis = n.reduce((best, value, k) => (Math.abs(value) > Math.abs(n[best]) + 1e-6 ? k : best), 0);
    const edge = n[axis] > 0 ? max : min;
    solid = Math.abs(position.getComponent(i, axis) - edge.getComponent(axis)) <= TOLERANCE;
  }
  known.set(geometry, { version: position.version, solid });
  return solid;
}
