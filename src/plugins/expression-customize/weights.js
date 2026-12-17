// 表情の重み { id: 0〜1 } が同じか（0 の項目は、ないものとみなす）
export function sameWeights(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((id) => (a[id] ?? 0) === (b[id] ?? 0));
}
