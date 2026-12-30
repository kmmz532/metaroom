// 見た目の部品が update で変化したかを調べる。animating() を書いていない見た目を、変化が続く間だけ動かし続けるために使う。
// 見た目の外にある物（光源など）の変化は分からないため、それだけを動かす見た目には animating() が要る
const SMALL = 1e-5; // これより小さい差は、変化とみなさない

export function viewSnapshot(view) {
  const values = [];
  (function walk(node) {
    const { position: p, quaternion: q, scale: s, material } = node;
    if (node !== view) values.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z); // 見た目そのものの位置は、物に合わせて本体が動かす
    values.push(node.visible ? 1 : 0);
    if (node.isLight) values.push(node.intensity);
    for (const each of Array.isArray(material) ? material : material ? [material] : []) {
      values.push(each.opacity, each.emissiveIntensity ?? 0);
      for (const color of [each.color, each.emissive]) if (color) values.push(color.r, color.g, color.b);
      if (each.map) values.push(each.map.offset.x, each.map.offset.y, each.map.rotation);
    }
    if (!node.visible) return;
    for (const child of node.children) walk(child);
  })(view);
  return values;
}

export const sameSnapshot = (a, b) => a.length === b.length && a.every((value, i) => Math.abs(value - b[i]) <= SMALL);
