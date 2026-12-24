// 位置の書き方をそろえる。[x, y, z]・{ x, y, z }・THREE.Vector3 を { x, y, z } にする。
// 読めない値は、黙って原点にせず理由付きのエラーにする。three.js に依存しない
//   name: エラーに出す項目名 / partial: true なら、{ x, z } のように省略した軸を 0 とする
const AXES = ['x', 'y', 'z'];

export function pointOf(value, { name = 'position', partial = false } = {}) {
  const read = Array.isArray(value)
    ? value.length === 3 && Object.fromEntries(AXES.map((axis, i) => [axis, value[i]]))
    : value !== null && typeof value === 'object' && AXES.some((axis) => value[axis] !== undefined) &&
      Object.fromEntries(AXES.map((axis) => [axis, partial ? value[axis] ?? 0 : value[axis]]));
  if (!read || !AXES.every((axis) => Number.isFinite(read[axis])))
    throw new Error(`${name} は [x, y, z] か { x, y, z } の数で指定してください: ${JSON.stringify(value)}`);
  return read;
}
