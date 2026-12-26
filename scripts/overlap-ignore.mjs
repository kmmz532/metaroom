// 重なりの検査結果から、意図したもの（sample/overlap-ignore.json）を除く
const RADIUS = 0.3;

export function applyIgnores(room, found, ignores) {
  const here = ignores.filter((entry) => entry.room === room);
  for (const { at, min, max, reason } of here)
    if (!reason || !(at?.length === 3 || (min?.length === 3 && max?.length === 3)))
      throw new Error(`${room} の除外には at（または min と max）と reason が必要です`);
  const used = new Set();
  const issues = found.filter((issue) => {
    const entry = here.find(({ kind, at, radius = RADIUS, min, max }) => (!kind || kind === issue.kind) &&
      (at ? Math.hypot(...at.map((v, i) => v - issue.at[i])) <= radius : issue.at.every((v, i) => v >= min[i] && v <= max[i])));
    if (entry) used.add(entry);
    return !entry;
  });
  return { issues, ignored: found.length - issues.length, unused: here.filter((entry) => !used.has(entry)) };
}
