// 重なりの検査結果から、意図したもの（sample/overlap-ignore.json）を除く
const RADIUS = 0.3;

export function applyIgnores(room, found, ignores) {
  const here = ignores.filter((entry) => entry.room === room);
  for (const { at, reason } of here)
    if (at?.length !== 3 || !reason) throw new Error(`${room} の除外には at と reason が必要です`);
  const used = new Set();
  const issues = found.filter((issue) => {
    const entry = here.find(({ at, radius = RADIUS }) => Math.hypot(...at.map((v, i) => v - issue.at[i])) <= radius);
    if (entry) used.add(entry);
    return !entry;
  });
  return { issues, ignored: found.length - issues.length, unused: here.filter((entry) => !used.has(entry)) };
}
